"""Personal planning endpoints: what's the air like where I am, when should I go,
and where can I play.

GET  /plan?lat&lon&activity&people[&when][&sensitive=1]   outlook + best windows
GET  /venues?lat&lon&activity[&sensitive=1]               places nearby, with the air at each

sensitive=1 tightens the limits for people with asthma, heart or lung conditions,
children, over-65s and pregnancy (see core/activities.py).

Locations are rounded to ~100 m before use; nothing ties a request to a person.
"""
from core.activities import ACTIVITIES, for_person, get_activity, group_advice, limits_for, mask_advice, verdict
from core.estimate import band_for, estimate_ground, haversine_km, iso_utc
from core.profile import IST
from core.outlook import best_windows, daily_outlook, point_outlook, window_now
from core.scoring import TIMES_OF_DAY
from core.sources import dedupe_sites
from core.weather import get_weather
from core.regions import REGIONS, region_for
from core.repo import get_repo
from core.venues import venues_near

STATION_RADIUS_KM = 30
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


def _sensitive(params):
    return str(params.get("sensitive", "")).lower() in ("1", "true", "yes")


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
    sensitive = _sensitive(params)
    activity = for_person(_activity(activity_key), sensitive)
    people = int(_num(params, "people", 1, 60, default=1))

    stations = nearby_stations(lat, lon)
    profiles = {s["id"]: s.get("profile") for s in stations}
    when = {w for w in (params.get("when") or "").split(",") if w}
    if when - set(TIMES_OF_DAY):
        raise BadRequest(f"when must be any of: {', '.join(TIMES_OF_DAY)}")
    weather = get_weather(lat, lon, now)
    # Through the end of the day after tomorrow (IST): 24 h for the main answer, all of it for the daily outlook.
    to_day3 = 72 - now.astimezone(IST).hour
    est, extended, shape = point_outlook(lat, lon, stations, profiles, now, hours=to_day3, weather=weather)
    hourly = extended[:24]
    windows, cleanest, excluded = best_windows(hourly, activity_key, activity, weather=weather, when=when)
    right_now = window_now(hourly, activity_key, activity)

    all_bad = bool(windows) and all(w["verdict"] == "avoid" for w in windows)
    tip = None
    if all_bad and activity_key != "errands":
        tip = f"Every outdoor slot in the next 24 h is too smoggy for a hard {activity['label'].lower()} session. Look for an indoor venue below, or keep it light and short."
    best = windows[0] if windows else None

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
        "days": daily_outlook(extended, activity_key, activity, weather=weather, when=when),
        "cleanest_window": cleanest,
        "excluded": excluded,
        "criteria": {k: activity[k] for k in ("ventilation_m3h", "cold_min_c", "fog_weight", "dark", "traffic_weight", "crowd")},
        "limits": list(limits_for(activity)),
        "sensitive": sensitive,
        "mask": mask_advice(activity_key, best["high"], activity) if best else None,
        "tip": tip,
    }


def venues(params, now):
    """Venues near a point with the air at each. Separate from /plan because the
    first request in a new area waits on OpenStreetMap."""
    lat, lon = _location(params)
    activity_key = params.get("activity") or "football"
    activity = for_person(_activity(activity_key), _sensitive(params))
    stations = nearby_stations(lat, lon)
    found, osm_ok = venues_near(get_repo(), lat, lon, activity)
    for v in found:
        v["air"] = venue_air(v, stations, now, activity)
        v["bookable"] = bool(v.get("booking_url") or v.get("website") or v.get("phone"))
    found.sort(key=lambda v: (VERDICT_RANK[v["air"]["verdict"]], not v["bookable"], not v.get("named", True), v["distance_km"]))
    return {"venues": found, "complete": osm_ok}
