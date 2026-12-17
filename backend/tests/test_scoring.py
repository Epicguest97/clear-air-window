import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from core.activities import ACTIVITIES  # noqa: E402
from core.outlook import best_windows, hourly_slots  # noqa: E402
from core.profile import IST  # noqa: E402
from core.scoring import in_availability, score_window  # noqa: E402
from core.weather import daylight_minutes, typical  # noqa: E402

# Thu 17 Dec 2026, 22:00 IST -> the next 24 h cover all of Friday's daylight.
NOW = datetime(2026, 12, 17, 16, 30, tzinfo=timezone.utc)


def flat_hourly(value=150, override=None):
    out = []
    for s in hourly_slots(NOW, 24):
        v = (override or {}).get(s["hour"], value)
        out.append({**s, "value": v, "low": v - 20, "high": v + 20, "projected": True, "band": {}})
    return out


def weather_with(**by_hour):
    w = typical(NOW)
    for key, hw in w["hours"].items():
        h = int(key[-2:])
        for field, mapping in by_hour.items():
            if h in mapping:
                hw[field] = mapping[h]
    return w


def test_daylight_minutes():
    w = typical(NOW)
    fri = lambda h: datetime(2026, 12, 18, h, tzinfo=IST)  # noqa: E731
    assert daylight_minutes(w, fri(12)) == 60
    assert daylight_minutes(w, fri(7)) == 55  # sunrise 07:05
    assert daylight_minutes(w, fri(17)) == 28  # sunset 17:28
    assert daylight_minutes(w, fri(20)) == 0


def test_cricket_never_picks_dark_but_football_can():
    # Air is cleanest at 8 PM tomorrow; cricket can't use it, football (floodlit turf) can.
    hourly = flat_hourly(200, {20: 60})
    w = typical(NOW)
    cricket, _, excluded = best_windows(hourly, "cricket", ACTIVITIES["cricket"], weather=w)
    assert all(9 <= int(c["start"][11:13]) <= 15 for c in cricket)
    assert excluded["daylight"] > 0
    football, _, _ = best_windows(hourly, "football", ACTIVITIES["football"], weather=w)
    assert football[0]["label"] == "8–9 PM"
    assert football[0]["parts"]["dark"] == ACTIVITIES["football"]["dark"]


def test_fog_moves_cricket_but_barely_affects_errands():
    # Equal air all day; dense fog 7-10 AM.
    hourly = flat_hourly(100)
    w = weather_with(visibility_m={7: 150, 8: 150, 9: 400, 10: 800})
    fog_morning = [hourly[i] for i in range(len(hourly)) if hourly[i]["hour"] in (8, 9)]
    cricket = score_window(fog_morning, ACTIVITIES["cricket"], w)
    errands = score_window(fog_morning[:1], ACTIVITIES["errands"], w)
    assert cricket["parts"]["fog"] == 60.0
    assert errands["parts"]["fog"] == 24.0
    picks, _, _ = best_windows(hourly, "cricket", ACTIVITIES["cricket"], weather=w)
    assert int(picks[0]["start"][11:13]) >= 11


def test_cold_penalty_depends_on_activity():
    hourly = flat_hourly(100)
    w = weather_with(temp_c={h: 6 for h in range(24)})
    one = [h for h in hourly if h["hour"] == 12]
    assert score_window(one, ACTIVITIES["run"], w)["parts"]["cold"] == 0.0  # runners fine above 4 C
    assert score_window(one, ACTIVITIES["cricket"], w)["parts"]["cold"] == 24.0  # (12 - 6) * 4


def test_errands_avoid_rush_and_evening_crowds():
    hourly = flat_hourly(100)
    w = typical(NOW)
    picks, _, _ = best_windows(hourly, "errands", ACTIVITIES["errands"], weather=w)
    for p in picks:
        h = int(p["start"][11:13])
        assert not (8 <= h < 10 or 17 <= h < 21)


def test_air_still_dominates():
    # A 150-point air difference beats rush-hour and crowd penalties.
    hourly = flat_hourly(300, {18: 80})
    picks, _, _ = best_windows(hourly, "errands", ACTIVITIES["errands"], weather=typical(NOW))
    assert picks[0]["label"] == "6–7 PM"
    assert "rush hour" in picks[0]["penalties"] and "busy shops" in picks[0]["penalties"]


def test_availability_filter():
    hourly = flat_hourly(200, {14: 60})  # cleanest at 2 PM
    picks, cleanest, excluded = best_windows(hourly, "football", ACTIVITIES["football"], weather=typical(NOW), when={"evening"})
    assert all(int(p["start"][11:13]) >= 16 for p in picks)
    assert cleanest["label"] == picks[0]["label"] or int(cleanest["start"][11:13]) >= 16
    assert excluded["availability"] > 0
    assert in_availability(datetime(2026, 12, 18, 7, tzinfo=IST), 2, {"morning"})
    assert not in_availability(datetime(2026, 12, 18, 14, tzinfo=IST), 1, {"morning"})


def test_dose_scales_with_breathing_and_duration():
    hourly = flat_hourly(100)
    w = typical(NOW)
    two = [h for h in hourly if h["hour"] in (14, 15)]
    football = score_window(two[:1], ACTIVITIES["football"], w)["dose_ug"]
    errands = score_window(two[:1], ACTIVITIES["errands"], w)["dose_ug"]
    cricket = score_window(two, ACTIVITIES["cricket"], w)["dose_ug"]
    assert football == round(120 * 2.9) and errands == round(120 * 1.2)
    assert cricket == round(120 * 1.7 * 2)


def test_projection_uses_forecast_shape():
    from core.estimate import iso_utc
    from core.outlook import point_outlook
    from datetime import timedelta

    st = [{"id": "s", "name": "S", "lat": 28.47, "lon": 77.50, "value": 200.0, "reported_at": iso_utc(NOW - timedelta(minutes=10))}]
    w = typical(NOW)
    for key, hw in w["hours"].items():
        hw["cams_pm25"] = 50.0 if key.endswith("T14") else 200.0
    _, hourly, shape = point_outlook(28.47, 77.50, st, {}, NOW, weather=w)
    assert shape == "forecast"
    at14 = next(h for h in hourly if h["hour"] == 14)
    at10 = next(h for h in hourly if h["hour"] == 10)
    assert at14["value"] < at10["value"] * 0.75
