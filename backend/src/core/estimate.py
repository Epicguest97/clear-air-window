"""Trust-weighted PM2.5 estimates for grounds that may or may not have a station nearby.

The idea: every station reading is evidence about a ground, but evidence gets weaker
the further away the station is and the longer ago it reported. We blend readings by
that trust, and we widen the uncertainty band when the evidence is weak, so a ground
with only a distant, hours-old reading never looks as certain as one with a station
next door.

Pure functions only: no AWS, no network. Everything here is unit-tested.
"""
import math
from datetime import datetime, timezone

# Tunables. Kept together so the writeup can quote them.
MAX_DISTANCE_KM = 25.0      # ignore stations further than this
MAX_AGE_H = 12.0            # ignore readings older than this
DIST_SCALE_KM = 2.0         # distance at which a station's weight halves
AGE_SCALE_H = 3.0           # e-folding time for staleness
INSTRUMENT_ERR = 0.10       # +/-10% baseline sensor error
DIST_PENALTY = 0.035        # extra relative error per effective km
AGE_PENALTY = 0.06          # extra relative error per effective hour
MIN_HALF_WIDTH = 5.0        # ug/m3

VALID_MAX = 999.0


def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def parse_ts(ts):
    """ISO-8601 string (or datetime) -> aware UTC datetime."""
    if isinstance(ts, datetime):
        return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    s = ts.replace("Z", "+00:00")
    dt = datetime.fromisoformat(s)
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def iso_utc(ts):
    """Normalise any timestamp to 'YYYY-MM-DDTHH:MM:SS+00:00' so strings sort by time."""
    return parse_ts(ts).astimezone(timezone.utc).isoformat(timespec="seconds")


def is_valid_value(v):
    return v is not None and isinstance(v, (int, float)) and not math.isnan(v) and 0 <= v <= VALID_MAX


def is_stuck(values, min_repeats=6):
    """True if the most recent `min_repeats` hourly values are all identical.

    `values` is ordered oldest -> newest. A sensor that reports the same number for
    six hours straight in Delhi winter is almost certainly frozen, not steady.
    """
    if len(values) < min_repeats:
        return False
    tail = values[-min_repeats:]
    return all(v == tail[0] for v in tail)


def distance_weight(d_km):
    return 1.0 / (1.0 + (d_km / DIST_SCALE_KM) ** 2)


def age_weight(age_h):
    return math.exp(-age_h / AGE_SCALE_H)


def usable_station(st):
    return (
        is_valid_value(st.get("value"))
        and st.get("reported_at")
        and not st.get("stuck")
        and st.get("lat") is not None
        and st.get("lon") is not None
    )


def estimate_ground(ground, stations, now):
    """Estimate PM2.5 at `ground` from `stations` as of `now` (aware datetime).

    stations: list of dicts with id, name, lat, lon, value, reported_at (ISO), stuck.
    Returns a dict with value/low/high/confidence and the stations it used, or a
    dict with value None if nothing usable is in range.
    """
    contributors = []
    for st in stations:
        if not usable_station(st):
            continue
        d = haversine_km(ground["lat"], ground["lon"], st["lat"], st["lon"])
        age_h = max(0.0, (now - parse_ts(st["reported_at"])).total_seconds() / 3600.0)
        if d > MAX_DISTANCE_KM or age_h > MAX_AGE_H:
            continue
        w = distance_weight(d) * age_weight(age_h)
        contributors.append(
            {
                "station_id": st["id"],
                "name": st.get("name", st["id"]),
                "distance_km": round(d, 2),
                "age_min": int(round(age_h * 60)),
                "value": float(st["value"]),
                "_w": w,
                "_age_h": age_h,
            }
        )

    if not contributors:
        return {
            "value": None,
            "low": None,
            "high": None,
            "confidence": "none",
            "confidence_reason": f"No working station within {int(MAX_DISTANCE_KM)} km has reported in the last {int(MAX_AGE_H)} h.",
            "contributors": [],
        }

    total_w = sum(c["_w"] for c in contributors)
    est = sum(c["_w"] * c["value"] for c in contributors) / total_w
    eff_d = sum(c["_w"] * c["distance_km"] for c in contributors) / total_w
    eff_age = sum(c["_w"] * c["_age_h"] for c in contributors) / total_w

    # Disagreement between stations (weighted std), only meaningful with 2+.
    if len(contributors) > 1:
        var = sum(c["_w"] * (c["value"] - est) ** 2 for c in contributors) / total_w
        spread = math.sqrt(var)
    else:
        spread = 0.0

    rel = INSTRUMENT_ERR + DIST_PENALTY * eff_d + AGE_PENALTY * eff_age
    half = max(MIN_HALF_WIDTH, math.sqrt((est * rel) ** 2 + spread ** 2))

    confidence, reason = classify_confidence(contributors)

    contributors.sort(key=lambda c: -c["_w"])
    for c in contributors:
        c["weight_share"] = round(c["_w"] / total_w, 3)
        del c["_w"], c["_age_h"]

    return {
        "value": round(est, 1),
        "low": round(max(0.0, est - half), 1),
        "high": round(est + half, 1),
        "half_width": round(half, 1),
        "confidence": confidence,
        "confidence_reason": reason,
        "effective_distance_km": round(eff_d, 2),
        "effective_age_min": int(round(eff_age * 60)),
        "contributors": contributors,
    }


def classify_confidence(contributors):
    near_fresh = [c for c in contributors if c["distance_km"] <= 2.0 and c["_age_h"] <= 1.0]
    if near_fresh:
        c = min(near_fresh, key=lambda c: c["distance_km"])
        return "high", f"{c['name']} is {fmt_km(c['distance_km'])} away and reported {fmt_age(c['age_min'])}."
    within_8 = [c for c in contributors if c["distance_km"] <= 8.0]
    fresh_4 = [c for c in contributors if c["_age_h"] <= 4.0]
    if not within_8:
        nearest = min(contributors, key=lambda c: c["distance_km"])
        return "low", f"Nearest working station is {fmt_km(nearest['distance_km'])} away."
    if not fresh_4:
        freshest = min(contributors, key=lambda c: c["_age_h"])
        return "low", f"Freshest nearby reading is {fmt_age(freshest['age_min'])}."
    nearest = min(contributors, key=lambda c: c["distance_km"])
    return "medium", f"Nearest station {nearest['name']} is {fmt_km(nearest['distance_km'])} away, reported {fmt_age(nearest['age_min'])}."


def fmt_km(d):
    return f"{int(round(d * 1000))} m" if d < 1 else f"{d:.1f} km"


def fmt_age(minutes):
    if minutes < 1:
        return "just now"
    if minutes < 60:
        return f"{minutes} min ago"
    h, m = divmod(minutes, 60)
    return f"{h} h {m} min ago" if m and h < 3 else f"{h} h ago"


CONF_RANK = {"high": 0, "medium": 1, "low": 2, "none": 3}


def overlap_ratio(a, b):
    """Overlap of two [low, high] ranges as a fraction of the narrower one."""
    lo = max(a["low"], b["low"])
    hi = min(a["high"], b["high"])
    if hi <= lo:
        return 0.0
    narrow = min(a["high"] - a["low"], b["high"] - b["low"]) or 1e-9
    return (hi - lo) / narrow


def rank_options(options, too_close_threshold=0.5):
    """Rank options (each with 'estimate' dict and 'label') by worst plausible value.

    Returns (ordered_options, verdict) where verdict explains the top pick and flags
    "too close to call" when the top two ranges overlap heavily.
    """
    usable = [o for o in options if o["estimate"]["value"] is not None]
    missing = [o for o in options if o["estimate"]["value"] is None]
    usable.sort(key=lambda o: (o["estimate"]["high"], CONF_RANK[o["estimate"]["confidence"]]))
    ordered = usable + missing

    if not usable:
        return ordered, {"pick": None, "too_close": False, "text": "No usable readings near any ground right now."}

    best = usable[0]
    verdict = {"pick": best["key"], "too_close": False, "runner_up": None}
    if len(usable) == 1:
        verdict["text"] = f"{best['label']} is the only option with usable readings."
        return ordered, verdict

    second = usable[1]
    verdict["runner_up"] = second["key"]
    ov = overlap_ratio(best["estimate"], second["estimate"])
    if ov >= too_close_threshold:
        verdict["too_close"] = True
        better_data = min((best, second), key=lambda o: (CONF_RANK[o["estimate"]["confidence"]], o["estimate"]["half_width"]))
        verdict["better_data"] = better_data["key"]
        verdict["text"] = (
            f"Too close to call between {best['label']} and {second['label']}: their ranges overlap. "
            f"{better_data['label']} has the more trustworthy data."
        )
    else:
        verdict["text"] = (
            f"{best['label']}: worst case about {best['estimate']['high']:.0f} µg/m³ vs "
            f"{second['estimate']['high']:.0f} at {second['label']}."
        )
    return ordered, verdict


# Indian National AQI breakpoints for PM2.5 (24h, ug/m3), used for colour bands.
BANDS = [
    (30, "good", "Good"),
    (60, "satisfactory", "Satisfactory"),
    (90, "moderate", "Moderate"),
    (120, "poor", "Poor"),
    (250, "very_poor", "Very poor"),
    (float("inf"), "severe", "Severe"),
]


def band_for(pm25):
    if pm25 is None:
        return {"key": "unknown", "label": "No data"}
    for limit, key, label in BANDS:
        if pm25 <= limit:
            return {"key": key, "label": label}


def practice_advice(high):
    """Plain advice for a cricket session given the worst plausible PM2.5."""
    if high is None:
        return "No reliable data: check again later."
    if high <= 60:
        return "Fine for a full session."
    if high <= 120:
        return "OK for skills and fielding; keep running drills short."
    if high <= 250:
        return "Light nets only, and skip fitness work. Anyone with asthma should sit out."
    return "Not advisable outdoors. Consider indoor nets or reschedule."
