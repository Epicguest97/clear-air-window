"""What people want to do, and what that means for smog and group size.

Intensity matters: a sprinting footballer breathes several times more air per minute
than someone walking to the shop, so the same PM2.5 is a bigger deal for them. The
thresholds below are deliberately simple and conservative; they are guidance, not
medical advice.
"""
import math

ACTIVITIES = {
    "cricket": {
        "ventilation_m3h": 1.7, "cold_min_c": 12, "fog_weight": 1.0, "dark": "exclude", "traffic_weight": 0.2, "crowd": False,
        "label": "Cricket",
        "osm_sports": ["cricket"],
        "duration_h": 2,
        "intensity": "high",
        "hours": (6, 18),
        "venue_word": "ground or box-cricket turf",
    },
    "football": {
        "ventilation_m3h": 2.9, "cold_min_c": 8, "fog_weight": 0.5, "dark": 8, "traffic_weight": 0.2, "crowd": False,
        "label": "Football / turf",
        "osm_sports": ["soccer", "futsal"],
        "duration_h": 1,
        "intensity": "high",
        "hours": (6, 23),
        "venue_word": "turf",
    },
    "badminton": {
        "ventilation_m3h": 1.9, "cold_min_c": 10, "fog_weight": 0.2, "dark": 3, "traffic_weight": 0.2, "crowd": False,
        "label": "Badminton",
        "osm_sports": ["badminton"],
        "duration_h": 1,
        "intensity": "medium",
        "hours": (6, 23),
        "venue_word": "court",
    },
    "basketball": {
        "ventilation_m3h": 2.8, "cold_min_c": 8, "fog_weight": 0.3, "dark": 12, "traffic_weight": 0.2, "crowd": False,
        "label": "Basketball",
        "osm_sports": ["basketball"],
        "duration_h": 1,
        "intensity": "high",
        "hours": (6, 21),
        "venue_word": "court",
    },
    "tennis": {
        "ventilation_m3h": 2.4, "cold_min_c": 10, "fog_weight": 0.5, "dark": 15, "traffic_weight": 0.2, "crowd": False,
        "label": "Tennis",
        "osm_sports": ["tennis"],
        "duration_h": 1,
        "intensity": "high",
        "hours": (6, 21),
        "venue_word": "court",
    },
    "run": {
        "ventilation_m3h": 2.9, "cold_min_c": 4, "fog_weight": 0.8, "dark": 25, "traffic_weight": 0.7, "crowd": False,
        "label": "Run or walk",
        "osm_sports": ["running"],
        "osm_kinds": ["park"],
        "duration_h": 1,
        "intensity": "high",
        "hours": (5, 21),
        "venue_word": "park",
    },
    "errands": {
        "ventilation_m3h": 1.2, "cold_min_c": 5, "fog_weight": 0.4, "dark": 0, "traffic_weight": 1.0, "crowd": True,
        "label": "Groceries & errands",
        "osm_kinds": ["shop"],
        "duration_h": 1,
        "intensity": "low",
        "hours": (7, 22),
        "venue_word": "shop",
    },
}

# Criteria fields (used by core/scoring.py):
#   ventilation_m3h  breathing rate during the activity (US EPA Exposure Factors
#                    Handbook ranges: light ~1.2, moderate ~1.6-1.9, vigorous ~2.4-3.0)
#   cold_min_c       below this, cold dry air starts to matter for this activity
#   fog_weight       how much low visibility hurts (cricket ball, runners on roads)
#   dark             "exclude" = needs daylight; a number = penalty for after dark
#   traffic_weight   exposure to rush-hour roads on the way / during the activity
#   crowd            shops get busy in the evening

# Worst-likely PM2.5 limits: (fine, caution). Above caution: avoid / go indoors.
LIMITS = {"high": (60, 120), "medium": (90, 200), "low": (120, 250)}

# People more sensitive to fine particles (asthma, heart or lung conditions, children,
# over-65s, pregnancy) get tighter limits. 0.6 is a conservative judgement call, not a
# clinical threshold: it turns "fine" for hard sport from 60 into 36 µg/m³.
SENSITIVE_FACTOR = 0.6


def get_activity(key):
    return ACTIVITIES.get(key)


def for_person(activity, sensitive=False):
    """The activity's criteria, with tighter limits if someone in the group is sensitive."""
    if not sensitive:
        return activity
    fine, caution = LIMITS[activity["intensity"]]
    return {**activity, "sensitive": True, "limits": (round(fine * SENSITIVE_FACTOR), round(caution * SENSITIVE_FACTOR))}


def limits_for(activity):
    return tuple(activity.get("limits") or LIMITS[activity["intensity"]])


def verdict(activity, high):
    """'go' | 'caution' | 'avoid' | 'unknown' for a worst-likely PM2.5."""
    if high is None:
        return "unknown"
    fine, caution = limits_for(activity)
    if high <= fine:
        return "go"
    if high <= caution:
        return "caution"
    return "avoid"


def advice(activity_key, high, activity=None):
    a = activity or ACTIVITIES[activity_key]
    v = verdict(a, high)
    if v == "unknown":
        return "No reliable air data near you right now."
    if activity_key == "errands":
        return {
            "go": "Fine to head out.",
            "caution": "OK for a quick trip. Wear an N95 if you're out for more than half an hour.",
            "avoid": "Keep it short and wear an N95, or order delivery.",
        }[v]
    if activity_key == "run":
        return {
            "go": "Fine for a run.",
            "caution": "Walk rather than run, and keep it under 45 minutes.",
            "avoid": "Skip the run outdoors. Try a treadmill or indoor workout.",
        }[v]
    return {
        "go": "Fine to play.",
        "caution": "OK to play. Take longer breaks and go easy on sprints.",
        "avoid": "Too smoggy for a hard session outdoors. Pick an indoor venue or another time.",
    }[v]


def mask_advice(activity_key, high, activity=None):
    """One plain line on masks (and medication for sensitive people), or None."""
    a = activity or ACTIVITIES[activity_key]
    if high is None:
        return None
    fine, _ = limits_for(a)
    meds = " Carry an inhaler or any prescribed medication." if a.get("sensitive") else ""
    if high <= fine:
        return ("Air is within the limit for sensitive people." + meds) if meds else None
    if a["intensity"] == "low" or (activity_key == "run" and high <= limits_for(a)[1]):
        return "Wear a well-fitted N95 outside: cloth and surgical masks do little against PM2.5." + meds
    return "A mask makes hard exercise hard to breathe through, so lower the intensity or play indoors instead." + meds


def group_advice(activity_key, people):
    """Plain suggestion for how a group of this size fits the activity."""
    n = max(1, int(people))
    if activity_key == "football":
        for size, fmt in ((10, "5-a-side"), (14, "7-a-side"), (22, "11-a-side")):
            if n <= size:
                short = size - n
                if short == 0:
                    return {"text": f"{n} is exactly a {fmt} game.", "short_by": 0, "format": fmt}
                if n >= size * 0.7:
                    return {"text": f"{fmt} needs {size}. You're {short} short. Bring a few friends, or play a smaller format.", "short_by": short, "format": fmt}
        if n < 7:
            return {"text": f"{n} is small for a match. Try a 3v3 on a small turf.", "short_by": 10 - n, "format": "small-sided"}
        return {"text": f"{n} players: book two turfs, or run 11-a-side with rolling subs.", "short_by": 0, "format": "11-a-side"}
    if activity_key == "cricket":
        if n <= 6:
            return {"text": f"{n} is right for a nets session. Box cricket needs about 12.", "short_by": 0, "format": "nets"}
        if n <= 16:
            short = max(0, 12 - n)
            extra = f" You're {short} short of two sides of 6." if short else ""
            return {"text": f"Box cricket on a turf works for {n}.{extra}", "short_by": short, "format": "box cricket"}
        short = max(0, 22 - n)
        return {"text": f"Enough for a full match{' with a few short' if short else ''}: book a proper ground.", "short_by": short, "format": "full match"}
    if activity_key in ("badminton", "tennis"):
        courts = math.ceil(n / 4)
        if n == 1:
            return {"text": "You need a partner for singles.", "short_by": 1, "format": "singles"}
        return {"text": f"{n} people: {courts} court{'s' if courts > 1 else ''} for doubles{', rotate in' if n % 4 else ''}.", "short_by": 0, "format": "doubles", "courts": courts}
    if activity_key == "basketball":
        if n < 6:
            return {"text": f"{n} works for half-court. Full court needs 10.", "short_by": 0, "format": "half-court"}
        short = max(0, 10 - n)
        return {"text": f"Full-court 5v5{f', {short} short' if short else ''}.", "short_by": short, "format": "5v5"}
    if activity_key == "run":
        return {"text": "Running together? Keep to the slowest runner's pace.", "short_by": 0, "format": "run"}
    return {"text": "", "short_by": 0, "format": None}
