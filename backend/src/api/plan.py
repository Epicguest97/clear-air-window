"""Personal planning endpoints: what's the air like where I am, when should I go,
where can I play, and who's playing.

GET  /plan?lat&lon&activity&people     outlook + best windows + venues + games
GET  /games?lat&lon[&activity]          open games within 15 km
POST /games                             create a game
POST /games/<id>/join | /leave          (x-client-id header identifies the device)
POST /venues                            add a venue with a booking link

Locations are rounded to ~100 m before use; nothing ties a request to a person.
"""
import hashlib
import re
import uuid
from datetime import timedelta
from urllib.parse import urlparse

from core.activities import ACTIVITIES, LIMITS, get_activity, group_advice, verdict
from core.estimate import band_for, estimate_ground, haversine_km, iso_utc, parse_ts
from core.outlook import best_windows, point_outlook, window_now
from core.scoring import TIMES_OF_DAY
from core.sources import dedupe_sites
from core.weather import get_weather
from core.regions import REGIONS, region_for
from core.repo import get_repo
from core.venues import venues_near

STATION_RADIUS_KM = 30
GAMES_RADIUS_KM = 15
MAX_OPEN_GAMES_PER_DEVICE = 5
VERDICT_RANK = {"go": 0, "caution": 1, "unknown": 2, "avoid": 3}


class BadRequest(Exception):
    pass


# ------------------------------------------------------------------ helpers


def _num(params, key, lo, hi, default=None, cast=float):
    raw = params.get(key, default)
    if raw is None:
        raise BadRequest(f"{key} is required")
    try:
        v = cast(raw)
    except (TypeError, ValueError):
        raise BadRequest(f"{key} must be a number")
    if not lo <= v <= hi:
        raise BadRequest(f"{key} must be between {lo} and {hi}")
    return v


def _location(params):
    lat = round(_num(params, "lat", -90, 90), 3)
    lon = round(_num(params, "lon", -180, 180), 3)
    if region_for(lat, lon) is None:
        names = " and ".join(r["name"] for r in REGIONS.values())
        raise BadRequest(f"Clear Air Window covers {names} for now. Pick a spot there.")
    return lat, lon


def _activity(key):
    a = get_activity(key)
    if not a:
        raise BadRequest(f"activity must be one of: {', '.join(ACTIVITIES)}")
    return a


def client_hash(event):
    headers = {k.lower(): v for k, v in (event.get("headers") or {}).items()}
    cid = headers.get("x-client-id", "")
    if not re.fullmatch(r"[A-Za-z0-9-]{16,64}", cid):
        raise BadRequest("missing device id; reload the page")
    return hashlib.sha256(cid.encode()).hexdigest()[:24]


def _clean_text(s, n):
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return s[:n]


def _clean_url(u):
    u = str(u or "").strip()
    if not u:
        return None
    p = urlparse(u)
    if p.scheme != "https" or not p.netloc or len(u) > 300:
        raise BadRequest("booking link must be a full https:// address")
    return u


def nearby_stations(lat, lon):
    out = []
    for s in dedupe_sites(get_repo().list_stations()):
        if s.get("lat") is not None and haversine_km(lat, lon, s["lat"], s["lon"]) <= STATION_RADIUS_KM:
            out.append(s)
    return out


# ------------------------------------------------------------------ plan


def venue_air(v, stations, now, activity):
    if v.get("indoor") is True:
        return {"indoor": True, "verdict": "go", "note": "Indoors: shielded from most of the smog."}
    e = estimate_ground({"id": v["id"], "name": v["name"], "lat": v["lat"], "lon": v["lon"]}, stations, now)
    return {
        "indoor": v.get("indoor"),
        "value": e["value"],
        "low": e["low"],
        "high": e["high"],
        "confidence": e["confidence"],
        "band": band_for(e["value"]),
        "verdict": verdict(activity, e["high"]),
        "nearest_station": e["contributors"][0]["name"] if e["contributors"] else None,
    }


def plan(params, now):
    lat, lon = _location(params)
    activity_key = params.get("activity") or "football"
    activity = _activity(activity_key)
    people = int(_num(params, "people", 1, 60, default=1))

    stations = nearby_stations(lat, lon)
    profiles = {s["id"]: s.get("profile") for s in stations}
    when = {w for w in (params.get("when") or "").split(",") if w}
    if when - set(TIMES_OF_DAY):
        raise BadRequest(f"when must be any of: {', '.join(TIMES_OF_DAY)}")
    weather = get_weather(lat, lon, now)
    est, hourly, shape = point_outlook(lat, lon, stations, profiles, now, weather=weather)
    windows, cleanest, excluded = best_windows(hourly, activity_key, activity, weather=weather, when=when)
    right_now = window_now(hourly, activity_key, activity)

    all_bad = bool(windows) and all(w["verdict"] == "avoid" for w in windows)
    tip = None
    if all_bad and activity_key != "errands":
        tip = f"Every outdoor slot in the next 24 h is too smoggy for a hard {activity['label'].lower()} session. Look for an indoor venue below, or keep it light and short."

    return {
        "now": iso_utc(now),
        "location": {"lat": lat, "lon": lon, "region": region_for(lat, lon), "region_name": REGIONS[region_for(lat, lon)]["name"]},
        "activity": {"key": activity_key, **{k: activity[k] for k in ("label", "duration_h", "intensity", "venue_word")}},
        "people": people,
        "group": group_advice(activity_key, people),
        "here": {
            "value": est["value"],
            "low": est["low"],
            "high": est["high"],
            "confidence": est["confidence"],
            "confidence_reason": est["confidence_reason"],
            "band": est["band"],
            "contributors": est["contributors"][:4],
        },
        "right_now": right_now,
        "hourly": hourly,
        "projection_shape": shape,
        "weather_source": weather["source"],
        "when": sorted(when),
        "best_windows": windows,
        "cleanest_window": cleanest,
        "excluded": excluded,
        "criteria": {k: activity[k] for k in ("ventilation_m3h", "cold_min_c", "fog_weight", "dark", "traffic_weight", "crowd")},
        "limits": list(LIMITS[activity["intensity"]]),
        "tip": tip,
        "games": games_near(lat, lon, activity_key, now, None, stations),
    }


def venues(params, now):
    """Venues near a point with the air at each. Separate from /plan because the
    first request in a new area waits on OpenStreetMap."""
    lat, lon = _location(params)
    activity_key = params.get("activity") or "football"
    activity = _activity(activity_key)
    stations = nearby_stations(lat, lon)
    found, osm_ok = venues_near(get_repo(), lat, lon, activity)
    for v in found:
        v["air"] = venue_air(v, stations, now, activity)
        v["bookable"] = bool(v.get("booking_url") or v.get("website") or v.get("phone"))
    found.sort(key=lambda v: (VERDICT_RANK[v["air"]["verdict"]], not v["bookable"], not v.get("named", True), v["distance_km"]))
    return {"venues": found, "complete": osm_ok}


# ------------------------------------------------------------------ games


def game_view(g, me, stations, now):
    start = parse_ts(g["start"])
    air = None
    hours_ahead = (start - now).total_seconds() / 3600
    if stations is not None and -1 <= hours_ahead <= 30:
        profiles = {s["id"]: s.get("profile") for s in stations}
        _, hourly, _ = point_outlook(g["lat"], g["lon"], stations, profiles, now, hours=32, weather=get_weather(g["lat"], g["lon"], now))
        slot = next((h for h in hourly if parse_ts(h["start"]) <= start < parse_ts(h["end"])), None)
        if slot and slot["value"] is not None:
            air = {"value": slot["value"], "high": slot["high"], "band": slot["band"], "verdict": verdict(ACTIVITIES[g["activity"]], slot["high"])}
    joiners = g.get("joiners") or []
    return {
        "id": g["id"],
        "activity": g["activity"],
        "activity_label": ACTIVITIES[g["activity"]]["label"],
        "venue_name": g["venue_name"],
        "venue_id": g.get("venue_id"),
        "lat": g["lat"],
        "lon": g["lon"],
        "start": g["start"],
        "duration_h": g.get("duration_h", 1),
        "players_needed": g["players_needed"],
        "joined": g.get("joined", 0),
        "spots_left": max(0, g["players_needed"] - g.get("joined", 0)),
        "host_name": g["host_name"],
        "note": g.get("note", ""),
        "booking_url": g.get("booking_url"),
        "mine": me is not None and g.get("host") == me,
        "you_joined": me is not None and me in joiners,
        "air": air,
    }


def games_near(lat, lon, activity_key, now, me, stations=None):
    out = []
    for g in get_repo().list_games():
        end = parse_ts(g["start"]) + timedelta(hours=g.get("duration_h", 1))
        if end < now:
            continue
        if activity_key and g["activity"] != activity_key:
            continue
        d = haversine_km(lat, lon, g["lat"], g["lon"])
        if d > GAMES_RADIUS_KM:
            continue
        v = game_view(g, me, stations, now)
        v["distance_km"] = round(d, 2)
        out.append(v)
    out.sort(key=lambda g: g["start"])
    return out


def list_games(params, event, now):
    lat, lon = _location(params)
    me = None
    try:
        me = client_hash(event)
    except BadRequest:
        pass
    activity_key = params.get("activity") or None
    if activity_key:
        _activity(activity_key)
    return games_near(lat, lon, activity_key, now, me, nearby_stations(lat, lon))


def create_game(data, event, now):
    me = client_hash(event)
    activity_key = data.get("activity")
    activity = _activity(activity_key)
    lat, lon = _location(data)
    venue_name = _clean_text(data.get("venue_name"), 80)
    host_name = _clean_text(data.get("host_name"), 30)
    if not venue_name or not host_name:
        raise BadRequest("venue and your name are required")
    try:
        start = parse_ts(data["start"])
    except (KeyError, ValueError, TypeError):
        raise BadRequest("start must be a date and time")
    if start < now - timedelta(minutes=30) or start > now + timedelta(days=7):
        raise BadRequest("games must start within the next 7 days")
    needed = int(_num(data, "players_needed", 1, 30))
    duration = int(_num(data, "duration_h", 1, 4, default=activity["duration_h"]))

    repo = get_repo()
    mine = [g for g in repo.list_games() if g.get("host") == me and parse_ts(g["start"]) > now]
    if len(mine) >= MAX_OPEN_GAMES_PER_DEVICE:
        raise BadRequest(f"You already have {MAX_OPEN_GAMES_PER_DEVICE} upcoming games posted")

    end = start + timedelta(hours=duration)
    g = {
        "id": "gm-" + uuid.uuid4().hex[:10],
        "activity": activity_key,
        "venue_name": venue_name,
        "venue_id": _clean_text(data.get("venue_id"), 40) or None,
        "lat": lat,
        "lon": lon,
        "start": iso_utc(start),
        "duration_h": duration,
        "players_needed": needed,
        "joined": 0,
        "host": me,
        "host_name": host_name,
        "note": _clean_text(data.get("note"), 160),
        "booking_url": _clean_url(data.get("booking_url")),
        "created_at": iso_utc(now),
        "expires_at": int(end.timestamp()) + 6 * 3600,
    }
    repo.put_game(g)
    return game_view(g, me, None, now)


def join_game(gid, event, now, leave=False):
    me = client_hash(event)
    repo = get_repo()
    g = repo.get_game(gid)
    if not g:
        raise BadRequest("That game no longer exists")
    if g.get("host") == me:
        raise BadRequest("You're hosting this game")
    if not leave and parse_ts(g["start"]) + timedelta(hours=g.get("duration_h", 1)) < now:
        raise BadRequest("That game has finished")
    updated = repo.leave_game(gid, me) if leave else repo.join_game(gid, me)
    if updated is None:
        raise BadRequest("You're not in this game" if leave else "That game is full, or you've already joined")
    return game_view(updated, me, None, now)


def cancel_game(gid, event):
    me = client_hash(event)
    repo = get_repo()
    g = repo.get_game(gid)
    if not g:
        raise BadRequest("That game no longer exists")
    if g.get("host") != me:
        raise BadRequest("Only the host can cancel a game")
    repo.delete_game(gid)
    return {"cancelled": gid}


# ------------------------------------------------------------------ community venues


def add_venue(data, event, now):
    me = client_hash(event)
    lat, lon = _location(data)
    name = _clean_text(data.get("name"), 80)
    if not name:
        raise BadRequest("venue name is required")
    sports = [s for s in (data.get("activities") or []) if s in ACTIVITIES]
    if not sports:
        raise BadRequest("pick at least one activity")
    osm_sports = sorted({x for s in sports for x in ACTIVITIES[s].get("osm_sports", [])})
    kinds = sorted({x for s in sports for x in ACTIVITIES[s].get("osm_kinds", [])})
    phone = _clean_text(data.get("phone"), 20) or None
    if phone and not re.fullmatch(r"[+0-9 ()-]{6,20}", phone):
        raise BadRequest("phone can only contain digits, spaces and + - ( )")
    v = {
        "id": "cv-" + uuid.uuid4().hex[:10],
        "name": name,
        "named": True,
        "kind": "pitch" if osm_sports or not kinds else kinds[0],
        "sports": osm_sports,
        "indoor": bool(data.get("indoor")),
        "lat": lat,
        "lon": lon,
        "booking_url": _clean_url(data.get("booking_url")),
        "phone": phone,
        "price_note": _clean_text(data.get("price_note"), 60) or None,
        "source": "community",
        "added_by": me,
        "added_at": iso_utc(now),
    }
    get_repo().put_community_venue(v)
    return {k: v[k] for k in v if k != "added_by"}


