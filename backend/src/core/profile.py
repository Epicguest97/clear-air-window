"""Hour-of-day profiles and practice-slot projections.

Delhi winter smog follows a strong daily cycle: it builds overnight under the
inversion, peaks around dawn and late evening, and thins out in the afternoon when
the boundary layer lifts. We learn that cycle per station from its own history and
use it to project the current estimate onto upcoming practice slots. No ML: a ratio
of hourly means, which is easy to explain and hard to break.
"""
from datetime import datetime, timedelta, timezone

from .estimate import band_for, fmt_age, fmt_km, parse_ts, practice_advice, rank_options

IST = timezone(timedelta(hours=5, minutes=30))

# Generic Delhi winter shape (IST hour -> relative level), used when a station has too
# little history. Normalised to mean 1 below.
_DEFAULT_RAW = [
    1.25, 1.28, 1.28, 1.25, 1.22, 1.20, 1.18, 1.15, 1.10, 1.00, 0.88, 0.78,
    0.70, 0.65, 0.62, 0.62, 0.66, 0.75, 0.90, 1.05, 1.15, 1.20, 1.22, 1.24,
]
_m = sum(_DEFAULT_RAW) / 24
DEFAULT_PROFILE = [round(v / _m, 3) for v in _DEFAULT_RAW]

MIN_SAMPLES_PER_HOUR = 3
MIN_HOURS_COVERED = 18

DEFAULT_SLOTS = [
    {"key": "0600", "label": "6–8 AM", "start": 6, "end": 8},
    {"key": "0700", "label": "7–9 AM", "start": 7, "end": 9},
    {"key": "1500", "label": "3–5 PM", "start": 15, "end": 17},
    {"key": "1600", "label": "4–6 PM", "start": 16, "end": 18},
]


def build_profile(readings):
    """readings: iterable of (ts, value). Returns 24 factors (mean 1) or None."""
    buckets = [[] for _ in range(24)]
    for ts, v in readings:
        if v is None or v < 0:
            continue
        h = parse_ts(ts).astimezone(IST).hour
        buckets[h].append(float(v))
    covered = [i for i, b in enumerate(buckets) if len(b) >= MIN_SAMPLES_PER_HOUR]
    if len(covered) < MIN_HOURS_COVERED:
        return None
    means = [sum(b) / len(b) if len(b) >= MIN_SAMPLES_PER_HOUR else None for b in buckets]
    # Fill gaps by linear interpolation around the clock.
    for i in range(24):
        if means[i] is None:
            prev_i = next(j for j in range(1, 24) if means[(i - j) % 24] is not None)
            next_i = next(j for j in range(1, 24) if means[(i + j) % 24] is not None)
            a, b = means[(i - prev_i) % 24], means[(i + next_i) % 24]
            means[i] = a + (b - a) * prev_i / (prev_i + next_i)
    overall = sum(means) / 24
    if overall <= 0:
        return None
    return [round(m / overall, 3) for m in means]


def ground_profile(estimate, station_profiles):
    """Blend contributing stations' profiles by their weight share.

    Returns (profile, learned) where learned is False if we fell back to the
    generic shape for most of the weight.
    """
    contributors = estimate.get("contributors") or []
    acc = [0.0] * 24
    learned_w = 0.0
    total = 0.0
    for c in contributors:
        p = station_profiles.get(c["station_id"])
        w = c["weight_share"]
        if p:
            learned_w += w
        else:
            p = DEFAULT_PROFILE
        for h in range(24):
            acc[h] += w * p[h]
        total += w
    if total == 0:
        return DEFAULT_PROFILE, False
    return [v / total for v in acc], learned_w >= 0.5


def upcoming_slots(now, slots=None, days=2):
    """Slot instances for today and tomorrow (IST) that haven't ended yet."""
    slots = slots or DEFAULT_SLOTS
    local = now.astimezone(IST)
    out = []
    for d in range(days):
        day = (local + timedelta(days=d)).date()
        day_label = "Today" if d == 0 else "Tomorrow"
        for s in slots:
            start = datetime(day.year, day.month, day.day, s["start"], tzinfo=IST)
            end = datetime(day.year, day.month, day.day, s["end"], tzinfo=IST)
            if end <= local:
                continue
            out.append(
                {
                    "key": f"{day.isoformat()}_{s['key']}",
                    "label": s["label"],
                    "day": day_label,
                    "date": day.isoformat(),
                    "start": start.isoformat(),
                    "end": end.isoformat(),
                    "hours": list(range(s["start"], s["end"])),
                    "in_progress": start <= local < end,
                }
            )
    return out


def project(estimate, profile, learned, now, slot, cams_ratio=None):
    """Project a ground's current estimate onto a slot.

    cams_ratio: forecast PM2.5 at the slot / forecast now (CAMS via Open-Meteo). When
    given, it's blended 60/40 with the station's usual daily cycle, because the
    forecast knows about tomorrow's wind and fog while the cycle knows the local
    pattern.
    """
    if estimate["value"] is None:
        return {"value": None, "low": None, "high": None, "projected": True, "band": band_for(None)}

    local = now.astimezone(IST)
    now_factor = profile[local.hour] or 1.0
    slot_factor = sum(profile[h] for h in slot["hours"]) / len(slot["hours"])
    start = parse_ts(slot["start"])
    hours_ahead = max(0.0, (start - now).total_seconds() / 3600.0)

    if slot["in_progress"]:
        ratio, extra_rel = 1.0, 0.0
    else:
        ratio = slot_factor / now_factor
        if cams_ratio is not None:
            ratio = 0.6 * cams_ratio + 0.4 * ratio
        # The further ahead and the less we know about this place's daily cycle,
        # the wider the band. A same-day weather forecast narrows it a little.
        base = 0.05 if learned else 0.10
        if cams_ratio is not None:
            base = min(base, 0.06)
        extra_rel = base + 0.005 * hours_ahead

    value = estimate["value"] * ratio
    half = estimate["half_width"] * ratio + value * extra_rel
    high = value + half
    return {
        "value": round(value, 1),
        "low": round(max(0.0, value - half), 1),
        "high": round(high, 1),
        "half_width": round(half, 1),
        "confidence": estimate["confidence"],
        "projected": not slot["in_progress"],
        "hours_ahead": round(hours_ahead, 1),
        "band": band_for(value),
        "advice": practice_advice(high),
    }


def plan_windows(grounds_with_estimates, station_profiles, now, slots=None):
    """Build the ground x slot matrix and pick the best window.

    grounds_with_estimates: list of (ground, estimate) pairs.
    """
    slot_list = upcoming_slots(now, slots)
    cells = {}
    options = []
    profile_info = {}
    for ground, est in grounds_with_estimates:
        prof, learned = ground_profile(est, station_profiles)
        profile_info[ground["id"]] = {"learned": learned}
        row = {}
        for s in slot_list:
            cell = project(est, prof, learned, now, s)
            row[s["key"]] = cell
            options.append(
                {
                    "key": f"{ground['id']}|{s['key']}",
                    "label": f"{ground['name']}, {s['day'].lower()} {s['label']}",
                    "estimate": cell,
                    "ground": ground,
                    "slot": s,
                    "current": est,
                }
            )
        cells[ground["id"]] = row

    ordered, verdict = rank_options(options)
    rec = None
    if verdict.get("pick"):
        best = next(o for o in ordered if o["key"] == verdict["pick"])
        rec = {
            "ground_id": best["ground"]["id"],
            "slot_key": best["slot"]["key"],
            "label": best["label"],
            "value": best["estimate"]["value"],
            "low": best["estimate"]["low"],
            "high": best["estimate"]["high"],
            "advice": best["estimate"]["advice"],
            "reason": recommendation_reason(best),
            "too_close": verdict["too_close"],
            "verdict": verdict["text"],
            "runner_up": verdict.get("runner_up"),
            "better_data": verdict.get("better_data"),
        }
    top = [
        {"key": o["key"], "label": o["label"], "high": o["estimate"]["high"], "value": o["estimate"]["value"]}
        for o in ordered[:5]
        if o["estimate"]["value"] is not None
    ]
    return {"slots": slot_list, "cells": cells, "recommendation": rec, "top": top, "profiles": profile_info}


def recommendation_reason(option):
    est = option["current"]
    parts = [f"Lowest worst case ({option['estimate']['high']:.0f} µg/m³)."]
    if est.get("contributors"):
        c = est["contributors"][0]
        parts.append(f"Based mainly on {c['name']}, {fmt_km(c['distance_km'])} away, reported {fmt_age(c['age_min'])}.")
    if option["estimate"].get("projected"):
        parts.append("Projected from this area's usual daily smog cycle.")
    return " ".join(parts)
