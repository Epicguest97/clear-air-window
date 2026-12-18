import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from core.estimate import (  # noqa: E402
    band_for,
    estimate_ground,
    haversine_km,
    is_stuck,
    iso_utc,
    overlap_ratio,
    rank_options,
)
from core.profile import DEFAULT_PROFILE, build_profile, plan_windows, upcoming_slots  # noqa: E402
from core.sources import merge_sources, parse_cpcb_time  # noqa: E402

NOW = datetime(2026, 12, 18, 4, 30, tzinfo=timezone.utc)  # 10:00 IST
GROUND = {"id": "g1", "name": "Ground", "lat": 28.5450, "lon": 77.1926}


def st(sid, lat, lon, value, age_h, **kw):
    return {"id": sid, "name": sid, "lat": lat, "lon": lon, "value": value,
            "reported_at": iso_utc(NOW - timedelta(hours=age_h)), **kw}


def test_haversine_sanity():
    # ITO to Anand Vihar is roughly 7.5 km
    d = haversine_km(28.6286, 77.2410, 28.6508, 77.3152)
    assert 7 < d < 8


def test_near_fresh_station_gives_narrow_high_confidence():
    est = estimate_ground(GROUND, [st("near", 28.5455, 77.1930, 200, 0.2)], NOW)
    assert est["confidence"] == "high"
    assert est["value"] == 200
    assert est["high"] - est["low"] < 60


def test_far_stale_station_gives_wide_low_confidence():
    est = estimate_ground(GROUND, [st("far", 28.65, 77.30, 200, 6)], NOW)  # ~15 km, 6 h
    assert est["confidence"] == "low"
    assert est["high"] - est["low"] > 200
    near = estimate_ground(GROUND, [st("near", 28.5455, 77.1930, 200, 0.2)], NOW)
    assert (est["high"] - est["low"]) > 3 * (near["high"] - near["low"])


def test_nearby_fresh_station_dominates_distant_stale_one():
    est = estimate_ground(GROUND, [st("near", 28.5460, 77.1930, 150, 0.2), st("far", 28.70, 77.30, 400, 5)], NOW)
    assert est["value"] < 160
    assert est["contributors"][0]["station_id"] == "near"
    assert est["contributors"][0]["weight_share"] > 0.95


def test_disagreeing_stations_widen_band():
    agree = estimate_ground(GROUND, [st("a", 28.56, 77.20, 200, 0.5), st("b", 28.53, 77.18, 200, 0.5)], NOW)
    disagree = estimate_ground(GROUND, [st("a", 28.56, 77.20, 120, 0.5), st("b", 28.53, 77.18, 280, 0.5)], NOW)
    assert (disagree["high"] - disagree["low"]) > (agree["high"] - agree["low"])


def test_excludes_stuck_invalid_too_old_and_too_far():
    stations = [
        st("stuck", 28.5455, 77.1930, 100, 0.1, stuck=True),
        st("neg", 28.5455, 77.1930, -5, 0.1),
        st("old", 28.5455, 77.1930, 100, 13),
        st("veryfar", 29.2, 77.9, 100, 0.1),
    ]
    est = estimate_ground(GROUND, stations, NOW)
    assert est["value"] is None and est["confidence"] == "none"


def test_is_stuck():
    assert is_stuck([150, 151, 150, 150, 150, 150, 150, 150])
    assert not is_stuck([150, 150, 150, 150, 150, 149])
    assert not is_stuck([150, 150, 150])


def test_rank_by_worst_case_not_point_estimate():
    # A: lower point estimate but very uncertain. B: slightly higher but precise.
    a = {"value": 140, "low": 40, "high": 300, "half_width": 160, "confidence": "low"}
    b = {"value": 160, "low": 145, "high": 175, "half_width": 15, "confidence": "high"}
    ordered, verdict = rank_options([{"key": "A", "label": "A", "estimate": a}, {"key": "B", "label": "B", "estimate": b}])
    assert ordered[0]["key"] == "B"


def test_too_close_to_call_names_better_data():
    a = {"value": 150, "low": 130, "high": 170, "half_width": 20, "confidence": "high"}
    b = {"value": 145, "low": 100, "high": 190, "half_width": 45, "confidence": "low"}
    _, verdict = rank_options([{"key": "A", "label": "A", "estimate": a}, {"key": "B", "label": "B", "estimate": b}])
    assert verdict["too_close"] is True
    assert verdict["better_data"] == "A"
    assert overlap_ratio(a, b) == 1.0


def test_clear_winner_not_too_close():
    a = {"value": 80, "low": 70, "high": 90, "half_width": 10, "confidence": "high"}
    b = {"value": 200, "low": 180, "high": 220, "half_width": 20, "confidence": "high"}
    _, verdict = rank_options([{"key": "A", "label": "A", "estimate": a}, {"key": "B", "label": "B", "estimate": b}])
    assert verdict["pick"] == "A" and not verdict["too_close"]


def test_bands():
    assert band_for(25)["key"] == "good"
    assert band_for(300)["key"] == "severe"
    assert band_for(None)["key"] == "unknown"


def test_build_profile_learns_afternoon_dip():
    readings = []
    start = datetime(2026, 12, 1, tzinfo=timezone.utc)
    for i in range(24 * 7):
        ts = start + timedelta(hours=i)
        ist_hour = (ts + timedelta(hours=5, minutes=30)).hour
        readings.append((iso_utc(ts), 100 if 13 <= ist_hour <= 16 else 250))
    p = build_profile(readings)
    assert p is not None
    assert p[14] < 0.6 < 1.0 < p[6]
    assert abs(sum(p) / 24 - 1) < 0.01


def test_build_profile_needs_enough_history():
    assert build_profile([(iso_utc(NOW), 100)]) is None


def test_upcoming_slots_skip_past():
    # 10:00 IST: today's morning slots are over, afternoon ones remain.
    slots = upcoming_slots(NOW)
    today = [s for s in slots if s["day"] == "Today"]
    assert [s["label"] for s in today] == ["3–5 PM", "4–6 PM"]
    assert len([s for s in slots if s["day"] == "Tomorrow"]) == 4


def test_windows_prefer_afternoon_with_default_profile():
    g = dict(GROUND)
    est = estimate_ground(g, [st("near", 28.5455, 77.1930, 200, 0.2)], NOW)
    w = plan_windows([(g, est)], {}, NOW)
    rec = w["recommendation"]
    assert rec["ground_id"] == "g1"
    assert "PM" in rec["label"]
    morning = w["cells"]["g1"][[s for s in w["slots"] if s["day"] == "Tomorrow"][0]["key"]]
    assert morning["value"] > rec["value"]
    assert DEFAULT_PROFILE[14] < DEFAULT_PROFILE[6]


def test_parse_cpcb_time_is_ist():
    assert parse_cpcb_time("17-12-2026 21:00:00") == "2026-12-17T15:30:00+00:00"


def test_merge_sources_same_site_takes_fresher():
    oaq = [{"id": "oaq-1", "name": "ITO", "lat": 28.6286, "lon": 77.2410, "value": 200, "reported_at": "2026-12-17T10:00:00+00:00", "source": "openaq"}]
    cpcb = [
        {"id": "cpcb-ito", "name": "ITO", "lat": 28.6287, "lon": 77.2411, "value": 210, "reported_at": "2026-12-17T11:00:00+00:00", "source": "cpcb"},
        {"id": "cpcb-other", "name": "X", "lat": 28.70, "lon": 77.10, "value": 150, "reported_at": "2026-12-17T11:00:00+00:00", "source": "cpcb"},
    ]
    merged = {s["id"]: s for s in merge_sources(oaq, cpcb)}
    assert set(merged) == {"oaq-1", "cpcb-other"}
    assert merged["oaq-1"]["value"] == 210 and merged["oaq-1"]["cross_check"]["value"] == 210


def test_region_for():
    from core.regions import region_for

    assert region_for(28.5462, 77.1880) == "delhi"
    assert region_for(28.4734, 77.4830) == "greater-noida"
    assert region_for(28.3670, 77.5410) == "greater-noida"  # Galgotias, south edge
    assert region_for(28.3920, 77.3000) == "faridabad"  # NIT Faridabad
    assert region_for(28.3410, 77.3250) == "faridabad"  # Ballabgarh
    assert region_for(27.17, 78.04) is None  # Agra


def test_dashboard_filters_by_region(tmp_path, monkeypatch):
    import json as _json

    import core.repo as repo_mod

    store = tmp_path / "store.json"
    monkeypatch.setenv("STORE", "file")
    monkeypatch.setenv("STORE_PATH", str(store))
    monkeypatch.setattr(repo_mod, "_repo", None)
    from api.app import route

    r = repo_mod.get_repo()
    r.put_station({**st("kp3", 28.4728, 77.4820, 220, 0.3), "name": "Knowledge Park III"})
    r.put_station({**st("ito", 28.6286, 77.2410, 250, 0.3), "name": "ITO"})
    r.put_ground({"id": "sharda", "name": "Sharda", "lat": 28.4734, "lon": 77.4830, "region": "greater-noida"})
    r.put_ground({"id": "iitd", "name": "IITD", "lat": 28.5462, "lon": 77.1880, "region": "delhi"})

    body = _json.loads(route("GET", "/dashboard", {"region": "greater-noida"}, {}, now=NOW)["body"])
    assert [g["id"] for g in body["grounds"]] == ["sharda"]
    assert {s["id"] for s in body["stations"]} == {"kp3"}
    assert body["grounds"][0]["estimate"]["confidence"] == "high"

    bad = route("GET", "/dashboard", {"region": "mars"}, {}, now=NOW)
    assert bad["statusCode"] == 400

    added = route("POST", "/grounds", {}, {"body": _json.dumps({"name": "GBU", "lat": 28.4246, "lon": 77.5254})}, now=NOW)
    assert _json.loads(added["body"])["region"] == "greater-noida"
    far = route("POST", "/grounds", {}, {"body": _json.dumps({"name": "Agra", "lat": 27.17, "lon": 78.04})}, now=NOW)
    assert far["statusCode"] == 400
    monkeypatch.setattr(repo_mod, "_repo", None)


def test_dedupe_sites_keeps_freshest_and_borrows_profile():
    from core.sources import dedupe_sites

    stations = [
        {"id": "oaq-1", "name": "New Industrial Town", "lat": 28.3925, "lon": 77.2905, "value": 105, "reported_at": "2026-12-18T14:00:00+00:00", "profile": {"14": 0.8}},
        {"id": "cpcb-nit", "name": "New Industrial Town, Faridabad - HSPCB", "lat": 28.3927, "lon": 77.2907, "value": 103, "reported_at": "2026-12-18T15:00:00+00:00"},
        {"id": "oaq-2", "name": "Sector 30", "lat": 28.4400, "lon": 77.3300, "value": 86, "reported_at": "2026-12-18T15:00:00+00:00"},
    ]
    out = {s["id"]: s for s in dedupe_sites(stations)}
    assert set(out) == {"cpcb-nit", "oaq-2"}
    assert out["cpcb-nit"]["value"] == 103
    assert out["cpcb-nit"]["cross_check"]["value"] == 105
    assert out["cpcb-nit"]["profile"] == {"14": 0.8}
