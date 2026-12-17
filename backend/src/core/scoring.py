"""How a time window is scored for an activity. Lower is better.

    score = Air + Cold + Fog + Dark + Rain + Traffic + Crowd

    Air     = 100 x worst-likely PM2.5 in the window / the activity's "fine" limit
              (60 for vigorous sport, 90 for badminton, 120 for errands)
    Cold    = 4 points per degree C the window averages below the activity's minimum
    Fog     = 60 x fog_weight x share of hours with visibility < 1 km
              + 20 x fog_weight x share with 1-2 km
    Dark    = the activity's dark penalty x share of the window after sunset;
              cricket needs daylight, so dark windows are excluded instead
    Rain    = 40 x share of hours with more than 0.5 mm of rain
    Traffic = 15 x traffic_weight x share of weekday hours in 8-10 AM or 5-8 PM
    Crowd   = 10 x share of hours in 6-9 PM (errands only: shops are packed)

Air dominates on purpose: in a Delhi winter it varies by hundreds of points
between dawn and mid-afternoon, while the others nudge between similar options or
rule out hours (fog for cricket, dark). Each part is returned so the app can show
why a time won.

Breathed-in dose = worst-likely PM2.5 x breathing rate x hours. It doesn't change
the ranking (it's the same air) but shows why a 2-hour football game in the same
air is a far bigger deal than a 1-hour grocery run.
"""
from .activities import LIMITS
from .estimate import parse_ts
from .profile import IST
from .weather import at, daylight_minutes

TIMES_OF_DAY = {
    "morning": (5, 11),
    "afternoon": (11, 16),
    "evening": (16, 22),
}


def in_availability(start_local, length, when):
    """when: set of 'morning'|'afternoon'|'evening'; empty = any time."""
    if not when:
        return True
    h0 = start_local.hour
    for w in when:
        lo, hi = TIMES_OF_DAY[w]
        if lo <= h0 and h0 + length <= hi + 1:  # allow finishing an hour into the next block
            return True
    return False


def score_window(hours, activity, weather):
    """hours: consecutive hourly outlook items (with value/low/high/start).

    Returns dict with total, parts, dose, weather summary; or excluded=True with reason.
    """
    n = len(hours)
    starts = [parse_ts(h["start"]) for h in hours]
    fine = LIMITS[activity["intensity"]][0]
    worst = max(h["high"] for h in hours)
    parts = {"air": round(100 * worst / fine, 1)}

    wx = [at(weather, t) or {} for t in starts]
    temps = [w.get("temp_c") for w in wx if w.get("temp_c") is not None]
    vis = [w.get("visibility_m") for w in wx]
    rain = [w.get("precip_mm") or 0 for w in wx]

    if temps:
        avg_t = sum(temps) / len(temps)
        parts["cold"] = round(4 * max(0.0, activity["cold_min_c"] - avg_t), 1)
    else:
        avg_t = None
        parts["cold"] = 0.0

    dense = sum(1 for v in vis if v is not None and v < 1000) / n
    thin = sum(1 for v in vis if v is not None and 1000 <= v < 2000) / n
    parts["fog"] = round(activity["fog_weight"] * (60 * dense + 20 * thin), 1)

    dark_share = sum(1 for t in starts if daylight_minutes(weather, t) < 45) / n
    if activity["dark"] == "exclude":
        if dark_share > 0:
            return {"excluded": True, "reason": "needs daylight"}
        parts["dark"] = 0.0
    else:
        parts["dark"] = round(activity["dark"] * dark_share, 1)

    parts["rain"] = round(40 * sum(1 for r in rain if r > 0.5) / n, 1)

    local = [t.astimezone(IST) for t in starts]
    rush = sum(1 for t in local if t.weekday() < 5 and (8 <= t.hour < 10 or 17 <= t.hour < 20)) / n
    parts["traffic"] = round(15 * activity["traffic_weight"] * rush, 1)
    parts["crowd"] = round(10 * sum(1 for t in local if 18 <= t.hour < 21) / n, 1) if activity.get("crowd") else 0.0

    total = round(sum(parts.values()), 1)
    dose = round(worst * activity["ventilation_m3h"] * n)
    min_vis = min((v for v in vis if v is not None), default=None)
    return {
        "excluded": False,
        "total": total,
        "parts": parts,
        "dose_ug": dose,
        "weather": {
            "temp_c": round(avg_t, 1) if avg_t is not None else None,
            "min_visibility_m": min_vis,
            "rain": any(r > 0.5 for r in rain),
            "dark": dark_share > 0,
        },
    }


def explain(parts):
    """Short plain-language reasons, biggest non-air factors first."""
    words = {
        "cold": "cold",
        "fog": "fog",
        "dark": "after dark",
        "rain": "rain",
        "traffic": "rush hour",
        "crowd": "busy shops",
    }
    return [words[k] for k, v in sorted(parts.items(), key=lambda kv: -kv[1]) if k != "air" and v >= 3]

