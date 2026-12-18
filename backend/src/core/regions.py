"""Regions the app serves. One ingest covers all of them; the API filters by region.

Greater Noida is deliberately its own region: it has far fewer stations than Delhi
(a couple of UPPCB sites in Knowledge Park plus Noida's), so most grounds there
lean on distant readings. That is exactly the case the uncertainty bands are for.
"""
from .estimate import haversine_km

REGIONS = {
    "delhi": {
        "id": "delhi",
        "name": "Delhi",
        "center": (28.6300, 77.1900),
        "zoom": 11,
        "station_radius_km": 30,
    },
    "noida": {
        "id": "noida",
        "name": "Noida",
        "center": (28.5700, 77.3500),
        "zoom": 12,
        "station_radius_km": 30,
    },
    "gurgaon": {
        "id": "gurgaon",
        "name": "Gurgaon",
        "center": (28.4600, 77.0500),
        "zoom": 12,
        "station_radius_km": 30,
    },
    "faridabad": {
        "id": "faridabad",
        "name": "Faridabad",
        "center": (28.4089, 77.3178),
        "zoom": 12,
        "station_radius_km": 30,
    },
    "greater-noida": {
        "id": "greater-noida",
        "name": "Greater Noida",
        "center": (28.4740, 77.5040),
        "zoom": 12,
        "station_radius_km": 30,
    },
}
DEFAULT_REGION = "delhi"

# Union of all regions, for ingestion: lon_min, lat_min, lon_max, lat_max.
INGEST_BBOX = (76.84, 28.28, 77.70, 28.88)
MAX_GROUND_DISTANCE_KM = 25  # a ground must be this close to some region's centre


def get_region(region_id):
    return REGIONS.get(region_id or DEFAULT_REGION)


def region_for(lat, lon):
    """Nearest region to a point, or None if it's outside every region."""
    best = min(REGIONS.values(), key=lambda r: haversine_km(lat, lon, *r["center"]))
    if haversine_km(lat, lon, *best["center"]) > MAX_GROUND_DISTANCE_KM:
        return None
    return best["id"]


def public(region):
    return {"id": region["id"], "name": region["name"], "center": list(region["center"]), "zoom": region["zoom"]}
