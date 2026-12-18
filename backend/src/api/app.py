"""API Lambda (Lambda Function URL).

GET    /dashboard   everything the app needs in one call (stations, ground estimates,
                    ranking, slot windows) for one region (?region=delhi|greater-noida).
                    Query: outage=<station_id>[,..] simulates
                    those stations going silent for `outage_hours` (default 5).
GET    /compare     ground estimates + ranking only
GET    /windows     ground x slot matrix + recommendation only
GET    /regions     list regions
GET    /grounds     list grounds
POST   /grounds     {name, lat, lon, id?} create or rename a ground
DELETE /grounds/<id>

Personal planning (see api/plan.py): GET /plan, GET|POST /games,
POST /games/<id>/join|leave, POST /venues.
"""
import base64
import json
import re
import uuid
from datetime import datetime, timedelta, timezone

from core.estimate import band_for, estimate_ground, haversine_km, iso_utc, parse_ts, practice_advice, rank_options
from core.profile import plan_windows
from core.regions import DEFAULT_REGION, REGIONS, get_region, public, region_for
from core.repo import get_repo
from core.sources import dedupe_sites

from api import plan as planner

MAX_GROUNDS = 40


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


def ground_region(g):
    return g.get("region") or region_for(g["lat"], g["lon"]) or DEFAULT_REGION


def load_state(params, now, region):
    repo = get_repo()
    c = region["center"]
    stations = [s for s in dedupe_sites(repo.list_stations()) if s.get("lat") is not None and haversine_km(s["lat"], s["lon"], *c) <= region["station_radius_km"]]
    grounds = sorted((g for g in repo.list_grounds() if ground_region(g) == region["id"]), key=lambda g: g.get("name", ""))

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
    region = get_region(params.get("region"))
    if region is None:
        return None
    stations, grounds = load_state(params, now, region)
    results, ranking = compare(stations, grounds, now)
    body = {
        "now": iso_utc(now),
        "region": public(region),
        "regions": [public(r) for r in REGIONS.values()],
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
    region = region_for(lat, lon)
    if region is None:
        names = " or ".join(r["name"] for r in REGIONS.values())
        return _resp(400, {"error": f"That spot is outside {names}. Pick a point closer to a campus."})
    repo = get_repo()
    gid = data.get("id")
    if gid and not re.fullmatch(r"[a-z0-9-]{1,40}", gid):
        return _resp(400, {"error": "bad id"})
    if not gid:
        if len(repo.list_grounds()) >= MAX_GROUNDS:
            return _resp(400, {"error": f"at most {MAX_GROUNDS} grounds"})
        gid = "g-" + uuid.uuid4().hex[:8]
    g = {"id": gid, "name": name, "lat": round(lat, 6), "lon": round(lon, 6), "region": region}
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
    try:
        if method == "GET" and path == "/plan":
            return _resp(200, planner.plan(params, now))
        if method == "GET" and path == "/venues":
            return _resp(200, planner.venues(params, now))
        if method == "GET" and path == "/games":
            return _resp(200, planner.list_games(params, event, now))
        if method == "POST" and path == "/games":
            return _resp(200, planner.create_game(_parse_body(event), event, now))
        m = re.fullmatch(r"/games/(gm-[a-f0-9]{10})/(join|leave)", path)
        if method == "POST" and m:
            return _resp(200, planner.join_game(m.group(1), event, now, leave=m.group(2) == "leave"))
        m = re.fullmatch(r"/games/(gm-[a-f0-9]{10})", path)
        if method == "DELETE" and m:
            return _resp(200, planner.cancel_game(m.group(1), event))
        if method == "POST" and path == "/venues":
            return _resp(200, planner.add_venue(_parse_body(event), event, now))
    except planner.BadRequest as e:
        return _resp(400, {"error": str(e)})
    except json.JSONDecodeError:
        return _resp(400, {"error": "invalid JSON"})

    views = {"/dashboard": ("compare", "windows"), "/compare": ("compare",), "/windows": ("windows",)}
    if method == "GET" and path in views:
        body = dashboard(params, now, parts=views[path])
        if body is None:
            return _resp(400, {"error": f"unknown region; use one of: {', '.join(REGIONS)}"})
        return _resp(200, body)
    if method == "GET" and path == "/regions":
        return _resp(200, [public(r) for r in REGIONS.values()])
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
