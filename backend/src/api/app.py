"""API Lambda (Lambda Function URL).

GET    /dashboard   everything the app needs in one call (stations, ground estimates,
                    ranking, slot windows). Query: outage=<station_id>[,..] simulates
                    those stations going silent for `outage_hours` (default 5).
GET    /compare     ground estimates + ranking only
GET    /windows     ground x slot matrix + recommendation only
GET    /grounds     list grounds
POST   /grounds     {name, lat, lon, id?} create or rename a ground
DELETE /grounds/<id>
"""
import base64
import json
import re
import uuid
from datetime import datetime, timedelta, timezone

from core.estimate import band_for, estimate_ground, haversine_km, iso_utc, parse_ts, practice_advice, rank_options
from core.profile import plan_windows
from core.repo import get_repo

MAX_GROUNDS = 25
NCR_RADIUS_KM = 80
NCR_CENTER = (28.6139, 77.2090)


def _resp(status, body):
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
        "body": json.dumps(body),
    }


def freshness(age_min):
    if age_min is None:
        return "unknown"
    if age_min <= 60:
        return "fresh"
    if age_min <= 240:
        return "aging"
    return "stale"


def load_state(params, now):
    repo = get_repo()
    stations = repo.list_stations()
    grounds = sorted(repo.list_grounds(), key=lambda g: g.get("name", ""))

    outage = {s for s in (params.get("outage") or "").split(",") if s}
    outage_hours = float(params.get("outage_hours") or 5)
    for st in stations:
        st["simulated_outage"] = st["id"] in outage
        if st["simulated_outage"]:
            st["reported_at"] = iso_utc(now - timedelta(hours=outage_hours))
        if st.get("reported_at"):
            st["age_min"] = int((now - parse_ts(st["reported_at"])).total_seconds() // 60)
        else:
            st["age_min"] = None
        st["freshness"] = freshness(st["age_min"])
    return stations, grounds


def compare(stations, grounds, now):
    results = []
    for g in grounds:
        est = estimate_ground(g, stations, now)
        est["band"] = band_for(est["value"])
        est["advice"] = practice_advice(est["high"])
        results.append((g, est))
    options = [{"key": g["id"], "label": g["name"], "estimate": e} for g, e in results]
    ordered, verdict = rank_options(options)
    return results, {"order": [o["key"] for o in ordered], **verdict}


def station_view(st):
    keep = ("id", "name", "lat", "lon", "value", "reported_at", "age_min", "freshness", "source", "provider", "stuck", "simulated_outage", "cross_check")
    out = {k: st.get(k) for k in keep}
    out["has_profile"] = bool(st.get("profile"))
    return out


def dashboard(params, now, parts=("compare", "windows")):
    stations, grounds = load_state(params, now)
    results, ranking = compare(stations, grounds, now)
    body = {
        "now": iso_utc(now),
        "data_mode": "sample" if any(s.get("source") == "sample" for s in stations) else "live",
        "stations": [station_view(s) for s in stations],
        "grounds": [{**g, "estimate": e} for g, e in results],
    }
    if "compare" in parts:
        body["ranking"] = ranking
    if "windows" in parts:
        profiles = {s["id"]: s.get("profile") for s in stations}
        body["windows"] = plan_windows(results, profiles, now)
    return body


def _parse_body(event):
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    return json.loads(raw)


def upsert_ground(data):
    name = str(data.get("name", "")).strip()[:60]
    try:
        lat, lon = float(data["lat"]), float(data["lon"])
    except (KeyError, TypeError, ValueError):
        return _resp(400, {"error": "lat and lon are required numbers"})
    if not name:
        return _resp(400, {"error": "name is required"})
    if haversine_km(lat, lon, *NCR_CENTER) > NCR_RADIUS_KM:
        return _resp(400, {"error": "ground must be in Delhi NCR"})
    repo = get_repo()
    gid = data.get("id")
    if gid and not re.fullmatch(r"[a-z0-9-]{1,40}", gid):
        return _resp(400, {"error": "bad id"})
    if not gid:
        if len(repo.list_grounds()) >= MAX_GROUNDS:
            return _resp(400, {"error": f"at most {MAX_GROUNDS} grounds"})
        gid = "g-" + uuid.uuid4().hex[:8]
    g = {"id": gid, "name": name, "lat": round(lat, 6), "lon": round(lon, 6)}
    if data.get("campus"):
        g["campus"] = str(data["campus"])[:60]
    repo.put_ground(g)
    return _resp(200, g)


def route(method, path, params, event, now=None):
    now = now or datetime.now(timezone.utc)
    if "at" in params:
        now = parse_ts(params["at"])
    path = "/" + path.strip("/")
    if method == "GET" and path in ("/", "/health"):
        return _resp(200, {"ok": True, "now": iso_utc(now)})
    if method == "GET" and path == "/dashboard":
        return _resp(200, dashboard(params, now))
    if method == "GET" and path == "/compare":
        return _resp(200, dashboard(params, now, parts=("compare",)))
    if method == "GET" and path == "/windows":
        return _resp(200, dashboard(params, now, parts=("windows",)))
    if method == "GET" and path == "/grounds":
        return _resp(200, get_repo().list_grounds())
    if method == "POST" and path == "/grounds":
        try:
            return upsert_ground(_parse_body(event))
        except json.JSONDecodeError:
            return _resp(400, {"error": "invalid JSON"})
    m = re.fullmatch(r"/grounds/([a-z0-9-]{1,40})", path)
    if method == "DELETE" and m:
        get_repo().delete_ground(m.group(1))
        return _resp(200, {"deleted": m.group(1)})
    return _resp(404, {"error": "not found"})


def handler(event, context):
    http = (event.get("requestContext") or {}).get("http") or {}
    method = http.get("method", "GET")
    path = event.get("rawPath", "/")
    params = event.get("queryStringParameters") or {}
    try:
        return route(method, path, params, event)
    except Exception as e:  # never leak a stack trace to the browser
        print(f"error: {e!r}")
        return _resp(500, {"error": "internal error"})
