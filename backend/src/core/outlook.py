"""Hour-by-hour outlook at any point, and the best windows for an activity."""
from datetime import timedelta

from .activities import advice, verdict
from .estimate import band_for, estimate_ground
from .profile import IST, ground_profile, project


def hourly_slots(now, hours=24):
    """One slot per hour, starting with the current hour (in progress)."""
    local = now.astimezone(IST).replace(minute=0, second=0, microsecond=0)
    out = []
    for i in range(hours):
        start = local + timedelta(hours=i)
        end = start + timedelta(hours=1)
        out.append(
            {
                "key": start.strftime("%Y-%m-%dT%H"),
                "start": start.isoformat(),
                "end": end.isoformat(),
                "hour": start.hour,
                "hours": [start.hour],
                "in_progress": i == 0,
                "day": "Today" if start.date() == local.date() else "Tomorrow",
            }
        )
    return out


def point_outlook(lat, lon, stations, profiles, now, hours=24):
    est = estimate_ground({"id": "point", "name": "here", "lat": lat, "lon": lon}, stations, now)
    est["band"] = band_for(est["value"])
    prof, learned = ground_profile(est, profiles)
    hourly = []
    for s in hourly_slots(now, hours):
        p = project(est, prof, learned, now, s)
        hourly.append({**{k: s[k] for k in ("key", "start", "end", "hour", "day", "in_progress")}, **{k: p.get(k) for k in ("value", "low", "high", "projected")}, "band": p["band"]})
    return est, hourly, learned


def fmt_hour(h):
    h %= 24
    suffix = "AM" if h < 12 else "PM"
    h12 = h % 12 or 12
    return f"{h12} {suffix}"


def window_label(start_hour, length):
    end = start_hour + length
    a, b = fmt_hour(start_hour), fmt_hour(end)
    if a[-2:] == b[-2:]:
        a = a[:-3]
    return f"{a}–{b}"


def best_windows(hourly, activity_key, activity, count=3):
    """Windows of the activity's length within its usual hours, ranked by worst hour."""
    length = activity["duration_h"]
    open_h, close_h = activity["hours"]
    cands = []
    for i in range(len(hourly) - length + 1):
        w = hourly[i : i + length]
        if w[0]["value"] is None:
            continue
        h0 = w[0]["hour"]
        if not (open_h <= h0 and h0 + length <= close_h):
            continue
        if any(x["hour"] != (h0 + j) % 24 for j, x in enumerate(w)):
            continue
        worst = max(x["high"] for x in w)
        mid = sum(x["value"] for x in w) / length
        cands.append(
            {
                "start": w[0]["start"],
                "end": w[-1]["end"],
                "day": w[0]["day"],
                "label": window_label(h0, length),
                "value": round(mid, 1),
                "high": round(worst, 1),
                "low": round(min(x["low"] for x in w), 1),
                "verdict": verdict(activity, worst),
                "advice": advice(activity_key, worst),
                "band": band_for(mid),
                "projected": any(x["projected"] for x in w),
                "now": w[0]["in_progress"],
            }
        )
    cands.sort(key=lambda c: c["high"])
    picked = []
    for c in cands:
        # Don't suggest three overlapping windows.
        if all(c["end"] <= p["start"] or c["start"] >= p["end"] for p in picked):
            picked.append(c)
        if len(picked) == count:
            break
    return picked


def window_now(hourly, activity_key, activity):
    """How 'going right now' looks, for the 'can I go now?' answer."""
    h = hourly[0] if hourly else None
    if not h or h["value"] is None:
        return None
    return {
        "value": h["value"],
        "low": h["low"],
        "high": h["high"],
        "verdict": verdict(activity, h["high"]),
        "advice": advice(activity_key, h["high"]),
        "band": h["band"],
    }

