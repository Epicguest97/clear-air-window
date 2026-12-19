"""Hour-by-hour outlook at any point, and the best windows for an activity."""
from datetime import timedelta

from .activities import advice, verdict
from .estimate import band_for, estimate_ground, parse_ts
from .profile import IST, ground_profile, project
from .scoring import explain, in_availability, score_window
from .weather import at, daylight_minutes


def day_label(d, today):
    ahead = (d - today).days
    return "Today" if ahead == 0 else "Tomorrow" if ahead == 1 else d.strftime("%A")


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
                "day": day_label(start.date(), local.date()),
            }
        )
    return out


def point_outlook(lat, lon, stations, profiles, now, hours=24, weather=None):
    """Returns (estimate, hourly, shape) where shape says what drove the projection."""
    est = estimate_ground({"id": "point", "name": "here", "lat": lat, "lon": lon}, stations, now)
    est["band"] = band_for(est["value"])
    prof, learned = ground_profile(est, profiles)

    cams_now = None
    if weather:
        w0 = at(weather, now)
        cams_now = w0.get("cams_pm25") if w0 else None

    hourly = []
    used_forecast = False
    for s in hourly_slots(now, hours):
        start = parse_ts(s["start"])
        w = at(weather, start) if weather else None
        cams_ratio = None
        if cams_now and w and w.get("cams_pm25"):
            cams_ratio = w["cams_pm25"] / cams_now
            used_forecast = True
        p = project(est, prof, learned, now, s, cams_ratio=cams_ratio)
        item = {k: s[k] for k in ("key", "start", "end", "hour", "day", "in_progress")}
        item.update({k: p.get(k) for k in ("value", "low", "high", "projected")})
        item["band"] = p["band"]
        if w:
            item["weather"] = {
                "temp_c": w.get("temp_c"),
                "visibility_m": w.get("visibility_m"),
                "precip_mm": w.get("precip_mm"),
                "dark": daylight_minutes(weather, start) < 45,
            }
        hourly.append(item)

    if used_forecast:
        shape = "forecast"
    elif learned:
        shape = "learned"
    else:
        shape = "typical"
    return est, hourly, shape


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


def best_windows(hourly, activity_key, activity, count=3, weather=None, when=None):
    """Windows of the activity's length, ranked by score (see core/scoring.py)."""
    length = activity["duration_h"]
    open_h, close_h = activity["hours"]
    weather = weather or {"hours": {}, "sun": {}, "source": "none"}
    cands, excluded = [], {"availability": 0, "daylight": 0}
    for i in range(len(hourly) - length + 1):
        w = hourly[i : i + length]
        if w[0]["value"] is None:
            continue
        h0 = w[0]["hour"]
        if not (open_h <= h0 and h0 + length <= close_h):
            continue
        if any(x["hour"] != (h0 + j) % 24 for j, x in enumerate(w)):
            continue
        start_local = parse_ts(w[0]["start"]).astimezone(IST)
        if not in_availability(start_local, length, when):
            excluded["availability"] += 1
            continue
        sc = score_window(w, activity, weather)
        if sc["excluded"]:
            excluded["daylight"] += 1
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
                "advice": advice(activity_key, worst, activity),
                "band": band_for(mid),
                "projected": any(x["projected"] for x in w),
                "now": w[0]["in_progress"],
                "score": sc["total"],
                "parts": sc["parts"],
                "dose_ug": sc["dose_ug"],
                "weather": sc["weather"],
                "penalties": explain(sc["parts"]),
            }
        )
    cands.sort(key=lambda c: (c["score"], c["start"]))
    picked = []
    for c in cands:
        if all(c["end"] <= p["start"] or c["start"] >= p["end"] for p in picked):
            picked.append(c)
        if len(picked) == count:
            break
    # Cleanest-air window, to show when the formula picked something else.
    cleanest = min(cands, key=lambda c: c["high"]) if cands else None
    return picked, cleanest, excluded


def window_now(hourly, activity_key, activity):
    h = hourly[0] if hourly else None
    if not h or h["value"] is None:
        return None
    return {
        "value": h["value"],
        "low": h["low"],
        "high": h["high"],
        "verdict": verdict(activity, h["high"]),
        "advice": advice(activity_key, h["high"], activity),
        "band": h["band"],
    }


def daily_outlook(hourly, activity_key, activity, weather=None, when=None, days=3):
    """One summary per calendar day (IST): the likely range during the activity's
    hours, its best window that day, and the weather that matters. Later days are
    projections with wider bands, and say so through the range."""
    by_day = {}
    for h in hourly:
        by_day.setdefault(h["key"][:10], []).append(h)
    open_h, close_h = activity["hours"]
    out = []
    for date, hs in list(by_day.items())[:days]:
        awake = [h for h in hs if open_h <= h["hour"] < close_h and h["value"] is not None]
        if not awake:
            continue
        picked, _, _ = best_windows(hs, activity_key, activity, count=1, weather=weather, when=when)
        best = picked[0] if picked else None
        vals = sorted(h["value"] for h in awake)
        typical = vals[len(vals) // 2]
        wx = [h.get("weather") or {} for h in awake]
        temps = [w["temp_c"] for w in wx if w.get("temp_c") is not None]
        vis = [w["visibility_m"] for w in wx if w.get("visibility_m") is not None]
        out.append(
            {
                "date": date,
                "day": hs[0]["day"],
                "from_hour": awake[0]["hour"],
                "typical": round(typical, 1),
                "low": round(min(h["low"] for h in awake), 1),
                "high": round(max(h["high"] for h in awake), 1),
                "band": band_for(typical),
                "verdict": verdict(activity, max(h["high"] for h in awake)),
                "best": {k: best[k] for k in ("start", "label", "value", "low", "high", "verdict", "band", "now")} if best else None,
                "temp_min": round(min(temps)) if temps else None,
                "temp_max": round(max(temps)) if temps else None,
                "fog": bool(vis) and min(vis) < 1000,
                "rain": any((w.get("precip_mm") or 0) > 0.5 for w in wx),
            }
        )
    return out
