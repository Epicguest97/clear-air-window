"""Hourly weather + CAMS PM2.5 forecast from Open-Meteo (free, no key).

Used for two things:
1. Activity-specific criteria: fog (visibility), cold, daylight, rain.
2. A forecast-based shape for the PM2.5 projection: CAMS knows that tomorrow is
   windier or foggier than usual; a station's historical profile doesn't.

If Open-Meteo can't be reached we fall back to a typical NCR December day and say so.
"""
import json
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta

from .profile import IST

WX_URL = "https://api.open-meteo.com/v1/forecast"
AQ_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
UA = "clear-air-window/0.3 (air-quality outing planner; hackathon prototype)"
CACHE_S = 3600
_cache = {}


def _get(url, params, timeout=8):
    req = urllib.request.Request(f"{url}?{urllib.parse.urlencode(params)}", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def fetch_open_meteo(lat, lon):
    common = {"latitude": lat, "longitude": lon, "timezone": "Asia/Kolkata", "forecast_days": 3}
    wx = _get(WX_URL, {**common, "hourly": "temperature_2m,visibility,relative_humidity_2m,wind_speed_10m,precipitation,is_day", "daily": "sunrise,sunset"})
    try:
        aq = _get(AQ_URL, {**common, "hourly": "pm2_5"})
    except Exception as e:  # weather alone is still useful
        print(f"open-meteo air quality failed: {e!r}")
        aq = None

    h = wx["hourly"]
    cams = dict(zip(aq["hourly"]["time"], aq["hourly"]["pm2_5"])) if aq else {}
    hours = {}
    for i, t in enumerate(h["time"]):  # "2026-12-18T14:00" (IST)
        hours[t[:13]] = {
            "temp_c": h["temperature_2m"][i],
            "visibility_m": h["visibility"][i],
            "humidity": h["relative_humidity_2m"][i],
            "wind_kmh": h["wind_speed_10m"][i],
            "precip_mm": h["precipitation"][i],
            "is_day": bool(h["is_day"][i]),
            "cams_pm25": cams.get(t),
        }
    d = wx["daily"]
    sun = {day: {"sunrise": sr, "sunset": ss} for day, sr, ss in zip(d["time"], d["sunrise"], d["sunset"])}
    return {"source": "forecast", "hours": hours, "sun": sun}


# Typical clear-ish NCR December day (IST hour): temperature and visibility.
_TYPICAL_T = [11, 10.5, 10, 9.5, 9, 8.5, 8, 8, 9, 11.5, 14, 16.5, 18.5, 19.5, 20, 19.5, 18, 16, 14.5, 13.5, 12.8, 12.2, 11.8, 11.4]
_TYPICAL_VIS = [3000, 2800, 2500, 2000, 1500, 1000, 700, 600, 700, 1200, 2500, 4000, 5000, 5500, 5500, 5000, 4000, 3500, 3200, 3000, 3000, 3000, 3000, 3000]


def typical(now, days=3):
    local = now.astimezone(IST)
    hours, sun = {}, {}
    for d in range(-1, days):
        day = (local + timedelta(days=d)).date()
        sun[day.isoformat()] = {"sunrise": f"{day.isoformat()}T07:05", "sunset": f"{day.isoformat()}T17:28"}
        for hr in range(24):
            key = f"{day.isoformat()}T{hr:02d}"
            hours[key] = {
                "temp_c": _TYPICAL_T[hr],
                "visibility_m": _TYPICAL_VIS[hr],
                "humidity": None,
                "wind_kmh": None,
                "precip_mm": 0.0,
                "is_day": 7 <= hr < 17,
                "cams_pm25": None,
            }
    return {"source": "typical", "hours": hours, "sun": sun}


fetch = fetch_open_meteo  # tests replace this


def get_weather(lat, lon, now):
    key = (round(lat, 1), round(lon, 1))
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < CACHE_S:
        return hit[1]
    try:
        data = fetch(key[0], key[1])
    except Exception as e:
        print(f"open-meteo failed, using typical December day: {e!r}")
        return typical(now)
    _cache[key] = (time.time(), data)
    return data


def hour_key(dt):
    return dt.astimezone(IST).strftime("%Y-%m-%dT%H")


def at(weather, dt):
    return weather["hours"].get(hour_key(dt))


def daylight_minutes(weather, dt):
    """Minutes of the hour starting at dt that fall between sunrise and sunset."""
    local = dt.astimezone(IST)
    s = weather["sun"].get(local.date().isoformat())
    if s:
        sr = datetime.fromisoformat(s["sunrise"]).replace(tzinfo=IST)
        ss = datetime.fromisoformat(s["sunset"]).replace(tzinfo=IST)
    else:
        day = local.replace(hour=0, minute=0, second=0, microsecond=0)
        sr, ss = day + timedelta(hours=7, minutes=5), day + timedelta(hours=17, minutes=28)
    start, end = max(local, sr), min(local + timedelta(hours=1), ss)
    return max(0, int((end - start).total_seconds() // 60))
