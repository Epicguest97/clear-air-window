"""Venues near a person: OpenStreetMap (via Overpass) plus community-added ones.

OSM coverage of Indian turfs is patchy: plenty of courts inside campuses and housing
societies, few named commercial turfs, almost no booking links. So community-added
venues (with a booking link) sit alongside OSM ones, and OSM venues that look private
are flagged rather than hidden.

OSM results are cached per 0.1 degree cell (about 11 km) for a week.
"""
import json
import math
import time
import urllib.parse
import urllib.request

from .estimate import haversine_km

# Public Overpass instances; the main one is often busy, so fall back to mirrors.
OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
CELL_DEG = 0.1
CELL_TTL_S = 7 * 86400
UA = "clear-air-window/0.2 (air-quality outing planner; hackathon prototype)"


def cell_key(lat_i, lon_i):
    return f"cell#{lat_i}_{lon_i}"


def cells_for(lat, lon, radius_km):
    dlat = radius_km / 111.0
    dlon = radius_km / (111.0 * math.cos(math.radians(lat)))
    lat_lo, lat_hi = math.floor((lat - dlat) / CELL_DEG), math.floor((lat + dlat) / CELL_DEG)
    lon_lo, lon_hi = math.floor((lon - dlon) / CELL_DEG), math.floor((lon + dlon) / CELL_DEG)
    return [(a, b) for a in range(lat_lo, lat_hi + 1) for b in range(lon_lo, lon_hi + 1)]


def overpass_query(south, west, north, east):
    bb = f"({south:.4f},{west:.4f},{north:.4f},{east:.4f})"
    return f"""[out:json][timeout:50];
(
  nwr{bb}["leisure"="pitch"]["sport"];
  nwr{bb}["leisure"="sports_centre"];
  nwr{bb}["leisure"="stadium"];
  nwr{bb}["leisure"="park"]["name"];
  nwr{bb}["shop"~"^(supermarket|convenience|greengrocer|grocery)$"];
  nwr{bb}["amenity"="marketplace"];
);
out center tags;"""


def fetch_overpass(cells):
    lats = [c[0] for c in cells]
    lons = [c[1] for c in cells]
    q = overpass_query(min(lats) * CELL_DEG, min(lons) * CELL_DEG, (max(lats) + 1) * CELL_DEG, (max(lons) + 1) * CELL_DEG)
    body = urllib.parse.urlencode({"data": q}).encode()
    last = None
    for url in OVERPASS_URLS:
        req = urllib.request.Request(url, data=body, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=18) as r:
                return json.loads(r.read().decode("utf-8")).get("elements", [])
        except Exception as e:  # try the next mirror
            print(f"overpass {url} failed: {e!r}")
            last = e
    raise last


SPORT_NAMES = {
    "soccer": "Football", "futsal": "Futsal", "cricket": "Cricket", "badminton": "Badminton",
    "basketball": "Basketball", "tennis": "Tennis", "volleyball": "Volleyball", "running": "Running",
    "multi": "Multi-sport",
}


def normalize(el):
    t = el.get("tags") or {}
    if "lat" in el:
        lat, lon = el["lat"], el["lon"]
    elif "center" in el:
        lat, lon = el["center"]["lat"], el["center"]["lon"]
    else:
        return None
    sports = [s.strip() for s in t.get("sport", "").split(";") if s.strip()]
    if t.get("shop") or t.get("amenity") == "marketplace":
        kind = "shop"
    else:
        kind = t.get("leisure", "other")

    if t.get("indoor") == "yes" or t.get("covered") == "yes" or (t.get("building") and t.get("building") != "no" and kind != "stadium"):
        indoor = True
    elif t.get("indoor") == "no" or kind in ("stadium", "park") or t.get("surface") in ("grass", "artificial_turf", "dirt"):
        indoor = False
    else:
        indoor = None

    name = t.get("name") or t.get("name:en")
    if not name:
        if kind == "shop":
            name = t.get("shop", "shop").replace("_", " ").capitalize()
        else:
            label = SPORT_NAMES.get(sports[0], sports[0].replace("_", " ").title()) if sports else "Sports"
            name = f"{label} {'centre' if kind == 'sports_centre' else 'court' if kind == 'pitch' else kind}".strip()

    return {
        "id": f"osm-{el['type'][0]}{el['id']}",
        "name": name,
        "named": bool(t.get("name") or t.get("name:en")),
        "kind": kind,
        "shop": t.get("shop") or ("marketplace" if t.get("amenity") == "marketplace" else None),
        "sports": sports,
        "indoor": indoor,
        "lat": round(lat, 6),
        "lon": round(lon, 6),
        "website": t.get("website") or t.get("contact:website") or t.get("url"),
        "phone": t.get("phone") or t.get("contact:phone"),
        "opening_hours": t.get("opening_hours"),
        "private": t.get("access") in ("private", "customers", "members", "no"),
        "surface": t.get("surface"),
        "maybe_indoor": kind == "sports_centre",
        "source": "osm",
    }


def load_osm(repo, lat, lon, radius_km, now_s=None, fetch=None, fetch_missing=True):
    """OSM venues around a point, refreshing stale cells with one Overpass call.

    Returns (venues, ok): ok is False if some cells couldn't be fetched."""
    now_s = now_s or time.time()
    fetch = fetch or fetch_overpass
    cells = cells_for(lat, lon, radius_km)
    cached = {c: repo.get_venue_cell(cell_key(*c)) for c in cells}
    missing = [c for c, item in cached.items() if not item or now_s - item.get("fetched_at", 0) > CELL_TTL_S]
    if missing and fetch_missing:
        try:
            elements = fetch(missing)
        except Exception as e:
            print(f"overpass failed: {e!r}")
            elements = None
        if elements is not None:
            buckets = {c: [] for c in missing}
            for el in elements:
                v = normalize(el)
                if not v:
                    continue
                c = (math.floor(v["lat"] / CELL_DEG), math.floor(v["lon"] / CELL_DEG))
                if c in buckets:
                    buckets[c].append(v)
            for c, vs in buckets.items():
                item = {"cell": cell_key(*c), "fetched_at": int(now_s), "venues": vs}
                repo.put_venue_cell(item)
                cached[c] = item
    out, ok = [], True
    for item in cached.values():
        if item:
            out.extend(item.get("venues", []))
        else:
            ok = False
    return out, ok


def matches(venue, activity):
    if venue["kind"] in activity.get("osm_kinds", []):
        return True
    sports = set(venue.get("sports") or [])
    wanted = set(activity.get("osm_sports", []))
    if sports & wanted:
        return True
    # Multi-sport pitches and sports centres with no listed sport could host most ball games.
    if wanted and venue["kind"] in ("pitch", "sports_centre") and (not sports or "multi" in sports):
        return "running" not in wanted
    return False


def venues_near(repo, lat, lon, activity, radius_km=8, limit=40, fetch_missing=True):
    """Returns (venues, osm_ok)."""
    osm, osm_ok = load_osm(repo, lat, lon, radius_km, fetch_missing=fetch_missing)
    community = repo.list_community_venues()
    seen, out = set(), []
    for v in community + osm:
        if v["id"] in seen or not matches(v, activity):
            continue
        d = haversine_km(lat, lon, v["lat"], v["lon"])
        if d > radius_km:
            continue
        seen.add(v["id"])
        out.append({**v, "distance_km": round(d, 2)})
    # Community and named places first (they're the ones you can actually book), then distance.
    out.sort(key=lambda v: (v["source"] != "community", not v.get("named", True), v["distance_km"]))
    return out[:limit], osm_ok
