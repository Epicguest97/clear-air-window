"""Air-quality sources: OpenAQ v3 (primary) and data.gov.in CPCB feed (fallback).

Both return normalised station dicts:
  {id, name, lat, lon, value (PM2.5 ug/m3), reported_at (UTC ISO), source}
`reported_at` is when the *station* measured, not when we fetched: that's the
number the captain needs to see.
"""
import json
import os
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from .estimate import haversine_km, is_valid_value, iso_utc
from .regions import INGEST_BBOX

# Delhi NCR incl. Noida and Greater Noida: lon_min, lat_min, lon_max, lat_max
NCR_BBOX = INGEST_BBOX
OPENAQ_BASE = "https://api.openaq.org/v3"
CPCB_URL = "https://api.data.gov.in/resource/3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69"
IST = timezone(timedelta(hours=5, minutes=30))
SAME_SITE_KM = 0.3
UA = "clear-air-window/0.1"


def _get_json(url, headers=None, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json", **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def get_secret(name):
    """Env var first (local dev), then SSM Parameter Store (Lambda)."""
    if os.environ.get(name):
        return os.environ[name]
    param = os.environ.get(name + "_PARAM")
    if not param:
        return None
    import boto3

    ssm = boto3.client("ssm")
    try:
        return ssm.get_parameter(Name=param, WithDecryption=True)["Parameter"]["Value"]
    except ssm.exceptions.ParameterNotFound:
        print(f"{param} not set; skipping that source")
        return None


def in_bbox(lat, lon, bbox=NCR_BBOX):
    return bbox[1] <= lat <= bbox[3] and bbox[0] <= lon <= bbox[2]


# ---------------------------------------------------------------- OpenAQ v3


class OpenAQ:
    def __init__(self, key, min_interval=1.05):
        self.key = key
        self.min_interval = min_interval  # free tier: 60 requests/minute
        self._last = 0.0

    def get(self, path, **params):
        wait = self.min_interval - (time.monotonic() - self._last)
        if wait > 0:
            time.sleep(wait)
        self._last = time.monotonic()
        url = f"{OPENAQ_BASE}{path}?{urllib.parse.urlencode(params)}"
        return _get_json(url, headers={"X-API-Key": self.key})

    def pm25_locations(self, bbox=NCR_BBOX, active_within_days=3):
        """Locations in bbox that have a PM2.5 sensor and reported recently."""
        data = self.get("/locations", bbox=",".join(str(x) for x in bbox), parameters_id=2, limit=1000)
        cutoff = datetime.now(timezone.utc) - timedelta(days=active_within_days)
        out = []
        for loc in data.get("results", []):
            sensor = next((s for s in loc.get("sensors", []) if s.get("parameter", {}).get("name") == "pm25"), None)
            last = (loc.get("datetimeLast") or {}).get("utc")
            coords = loc.get("coordinates") or {}
            if not sensor or not last or coords.get("latitude") is None:
                continue
            if datetime.fromisoformat(last.replace("Z", "+00:00")) < cutoff:
                continue
            out.append(
                {
                    "location_id": loc["id"],
                    "sensor_id": sensor["id"],
                    "name": loc.get("name") or f"OpenAQ {loc['id']}",
                    "provider": (loc.get("provider") or {}).get("name"),
                    "lat": coords["latitude"],
                    "lon": coords["longitude"],
                }
            )
        return out

    def latest(self, loc):
        data = self.get(f"/locations/{loc['location_id']}/latest")
        for r in data.get("results", []):
            if r.get("sensorsId") == loc["sensor_id"]:
                ts = (r.get("datetime") or {}).get("utc")
                if ts and is_valid_value(r.get("value")):
                    return iso_utc(ts), float(r["value"])
        return None

    def hourly(self, sensor_id, since, until):
        """Hourly averages for a sensor, as [(ts_iso, value)]. ts = end of the hour."""
        out, page = [], 1
        while True:
            data = self.get(
                f"/sensors/{sensor_id}/hours",
                datetime_from=since.isoformat(),
                datetime_to=until.isoformat(),
                limit=1000,
                page=page,
            )
            results = data.get("results", [])
            for r in results:
                ts = (((r.get("period") or {}).get("datetimeTo")) or {}).get("utc")
                if ts and is_valid_value(r.get("value")):
                    out.append((iso_utc(ts), float(r["value"])))
            if len(results) < 1000:
                return out
            page += 1


def fetch_openaq(key, max_locations=120):
    client = OpenAQ(key)
    stations = []
    for loc in client.pm25_locations()[:max_locations]:
        try:
            got = client.latest(loc)
        except Exception as e:  # one bad location shouldn't sink the run
            print(f"openaq latest failed for {loc['location_id']}: {e}")
            continue
        if not got:
            continue
        ts, v = got
        stations.append(
            {
                "id": f"oaq-{loc['location_id']}",
                "name": loc["name"],
                "lat": loc["lat"],
                "lon": loc["lon"],
                "value": v,
                "reported_at": ts,
                "source": "openaq",
                "provider": loc.get("provider"),
                "sensor_id": loc["sensor_id"],
            }
        )
    return stations


# ---------------------------------------------------------------- data.gov.in CPCB


def _slug(s):
    return "".join(ch.lower() if ch.isalnum() else "-" for ch in s).strip("-")[:60]


def parse_cpcb_time(s):
    """'17-12-2026 21:00:00' (IST) -> UTC ISO."""
    dt = datetime.strptime(s.strip(), "%d-%m-%Y %H:%M:%S").replace(tzinfo=IST)
    return iso_utc(dt)


def fetch_cpcb(key, states=("Delhi", "Haryana", "Uttar_Pradesh")):
    stations = []
    for state in states:
        params = {
            "api-key": key,
            "format": "json",
            "limit": 1000,
            "filters[state]": state,
            "filters[pollutant_id]": "PM2.5",
        }
        try:
            data = _get_json(f"{CPCB_URL}?{urllib.parse.urlencode(params)}", timeout=30)
        except Exception as e:
            print(f"cpcb fetch failed for {state}: {e}")
            continue
        for r in data.get("records", []):
            try:
                lat, lon = float(r["latitude"]), float(r["longitude"])
                v = float(r["avg_value"])
                ts = parse_cpcb_time(r["last_update"])
            except (KeyError, TypeError, ValueError):
                continue
            if not in_bbox(lat, lon) or not is_valid_value(v):
                continue
            stations.append(
                {
                    "id": f"cpcb-{_slug(r['station'])}",
                    "name": r["station"].split(",")[0].strip(),
                    "lat": lat,
                    "lon": lon,
                    "value": v,
                    "reported_at": ts,
                    "source": "cpcb",
                    "provider": "CPCB",
                }
            )
    return stations


def dedupe_sites(stations):
    """Collapse stored stations that are the same physical site (within SAME_SITE_KM).

    Ingest merges OpenAQ and CPCB within one run, but if OpenAQ skips a site in one
    run, the CPCB copy is stored under its own id and both records live on. Counting
    one sensor twice would overweight it, so keep the freshest reading per site and
    remember the other as a cross-check."""
    ordered = sorted(stations, key=lambda s: s.get("reported_at") or "", reverse=True)
    kept = []
    for s in ordered:
        if s.get("lat") is None:
            continue
        twin = next((k for k in kept if haversine_km(k["lat"], k["lon"], s["lat"], s["lon"]) <= SAME_SITE_KM), None)
        if twin is None:
            kept.append(dict(s))
            continue
        if "cross_check" not in twin and s.get("value") is not None:
            twin["cross_check"] = {"source": s.get("source"), "value": s["value"], "reported_at": s.get("reported_at")}
        if not twin.get("profile") and s.get("profile"):
            twin["profile"] = s["profile"]  # the older record may hold the longer history
    return kept


def merge_sources(primary, secondary):
    """Merge two station lists. A secondary station within SAME_SITE_KM of a primary
    one is the same physical site: keep the primary id, but take whichever reading
    is fresher (and remember the other one for cross-checking)."""
    merged = {s["id"]: dict(s) for s in primary}
    for s in secondary:
        twin = next(
            (p for p in merged.values() if p["id"].split("-")[0] != s["id"].split("-")[0] and haversine_km(p["lat"], p["lon"], s["lat"], s["lon"]) <= SAME_SITE_KM),
            None,
        )
        if twin is None:
            merged[s["id"]] = dict(s)
            continue
        twin["cross_check"] = {"source": s["source"], "value": s["value"], "reported_at": s["reported_at"]}
        if s["reported_at"] > twin["reported_at"]:
            twin.update(value=s["value"], reported_at=s["reported_at"], source=s["source"])
    return list(merged.values())
