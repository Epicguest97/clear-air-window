import json
import os
import sys
from datetime import datetime, timedelta, timezone

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import core.repo as repo_mod  # noqa: E402
import core.venues as venues_mod  # noqa: E402
from core.activities import group_advice, verdict, ACTIVITIES  # noqa: E402
from core.estimate import iso_utc  # noqa: E402
from core.outlook import best_windows, hourly_slots, window_label  # noqa: E402
from core.venues import cells_for, matches, normalize  # noqa: E402

NOW = datetime(2026, 12, 18, 4, 30, tzinfo=timezone.utc)  # 10:00 IST
HOME = (28.474, 77.504)  # Greater Noida
CID = {"headers": {"x-client-id": "test-device-0000000001"}}
CID2 = {"headers": {"x-client-id": "test-device-0000000002"}}

FAKE_OSM = [
    {"type": "way", "id": 1, "center": {"lat": 28.476, "lon": 77.506}, "tags": {"leisure": "pitch", "sport": "soccer", "name": "Kick Off Turf", "surface": "artificial_turf", "website": "https://example.org/kickoff"}},
    {"type": "way", "id": 2, "center": {"lat": 28.480, "lon": 77.500}, "tags": {"leisure": "sports_centre", "building": "yes", "sport": "badminton;soccer", "name": "Indoor Arena"}},
    {"type": "way", "id": 3, "center": {"lat": 28.470, "lon": 77.510}, "tags": {"leisure": "pitch", "sport": "basketball"}},
    {"type": "node", "id": 4, "lat": 28.475, "lon": 77.503, "tags": {"shop": "supermarket", "name": "Daily Mart", "opening_hours": "08:00-22:00"}},
    {"type": "way", "id": 5, "center": {"lat": 28.472, "lon": 77.502}, "tags": {"leisure": "pitch", "sport": "soccer", "access": "private"}},
]


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("STORE", "file")
    monkeypatch.setenv("STORE_PATH", str(tmp_path / "store.json"))
    monkeypatch.setattr(repo_mod, "_repo", None)
    import core.weather as weather_mod

    weather_mod._cache.clear()
    monkeypatch.setattr(weather_mod, "fetch", lambda lat, lon: (_ for _ in ()).throw(OSError("offline in tests")))
    calls = []
    monkeypatch.setattr(venues_mod, "fetch_overpass", lambda cells: calls.append(cells) or FAKE_OSM)
    r = repo_mod.get_repo()
    r.put_station({"id": "kp3", "name": "Knowledge Park III", "lat": 28.4728, "lon": 77.4820, "value": 220.0, "reported_at": iso_utc(NOW - timedelta(minutes=20))})
    from api.app import route

    def call(method, path, params=None, body=None, ev=CID):
        event = dict(ev)
        if body is not None:
            event["body"] = json.dumps(body)
        resp = route(method, path, params or {}, event, now=NOW)
        return resp["statusCode"], json.loads(resp["body"])

    call.overpass_calls = calls
    yield call
    monkeypatch.setattr(repo_mod, "_repo", None)


def test_normalize_and_match():
    turf = normalize(FAKE_OSM[0])
    assert turf["name"] == "Kick Off Turf" and turf["indoor"] is False and turf["website"]
    arena = normalize(FAKE_OSM[1])
    assert arena["indoor"] is True
    complex_ = normalize({"type": "way", "id": 9, "center": {"lat": 28.47, "lon": 77.5}, "tags": {"leisure": "sports_centre", "name": "Big Complex"}})
    assert complex_["indoor"] is None and complex_["maybe_indoor"]
    unnamed = normalize(FAKE_OSM[2])
    assert unnamed["name"] == "Basketball court" and not unnamed["named"]
    assert normalize(FAKE_OSM[4])["private"] is True
    shop = normalize(FAKE_OSM[3])
    assert shop["kind"] == "shop"
    assert matches(turf, ACTIVITIES["football"]) and not matches(turf, ACTIVITIES["errands"])
    assert matches(shop, ACTIVITIES["errands"])
    assert matches(arena, ACTIVITIES["badminton"])


def test_cells_cover_radius():
    cells = cells_for(28.474, 77.504, 8)
    assert (284, 775) in cells and len(cells) >= 4


def test_group_advice():
    assert group_advice("football", 9)["short_by"] == 1
    assert group_advice("football", 10)["short_by"] == 0
    assert group_advice("badminton", 6)["courts"] == 2
    assert group_advice("cricket", 4)["format"] == "nets"


def test_verdict_depends_on_intensity():
    assert verdict(ACTIVITIES["football"], 100) == "caution"
    assert verdict(ACTIVITIES["errands"], 100) == "go"
    assert verdict(ACTIVITIES["run"], 200) == "avoid"


def test_window_label():
    assert window_label(15, 1) == "3–4 PM"
    assert window_label(11, 2) == "11 AM–1 PM"


def test_best_windows_respect_hours_and_dont_overlap():
    hourly = []
    for s in hourly_slots(NOW, 24):
        v = 100 if 14 <= s["hour"] <= 16 else 300
        hourly.append({**s, "value": v, "low": v - 20, "high": v + 20, "projected": not s["in_progress"], "band": {}})
    wins, cleanest, _ = best_windows(hourly, "cricket", ACTIVITIES["cricket"])
    assert wins[0]["label"] == "2–4 PM" and cleanest["label"] == "2–4 PM"
    for a in wins:
        h = int(a["start"][11:13])
        assert 6 <= h and h + 2 <= 18
    for i, a in enumerate(wins):
        for b in wins[i + 1:]:
            assert a["end"] <= b["start"] or a["start"] >= b["end"]


def test_plan_end_to_end(api):
    status, body = api("GET", "/plan", {"lat": HOME[0], "lon": HOME[1], "activity": "football", "people": 9})
    assert status == 200
    assert body["here"]["value"] is not None
    assert len(body["hourly"]) == 24
    assert body["best_windows"]
    assert body["group"]["short_by"] == 1
    status, vb = api("GET", "/venues", {"lat": HOME[0], "lon": HOME[1], "activity": "football"})
    assert status == 200 and vb["complete"]
    names = [v["name"] for v in vb["venues"]]
    assert "Kick Off Turf" in names and "Indoor Arena" in names and "Daily Mart" not in names
    arena = next(v for v in vb["venues"] if v["name"] == "Indoor Arena")
    assert arena["air"]["indoor"] is True and arena["air"]["verdict"] == "go"
    # OSM cached: a second call doesn't hit Overpass again
    api("GET", "/venues", {"lat": HOME[0], "lon": HOME[1], "activity": "errands"})
    assert len(api.overpass_calls) == 1


def test_plan_rejects_outside_area_and_bad_activity(api):
    assert api("GET", "/plan", {"lat": 19.07, "lon": 72.87, "activity": "football"})[0] == 400
    assert api("GET", "/plan", {"lat": HOME[0], "lon": HOME[1], "activity": "polo"})[0] == 400


def test_games_flow(api):
    start = iso_utc(NOW + timedelta(hours=6))
    status, g = api("POST", "/games", body={"activity": "football", "venue_name": "Kick Off Turf", "lat": 28.476, "lon": 77.506, "start": start, "players_needed": 2, "host_name": "Aman", "note": "5-a-side, bring bibs"})
    assert status == 200 and g["mine"] and g["spots_left"] == 2

    status, games = api("GET", "/games", {"lat": HOME[0], "lon": HOME[1]}, ev=CID2)
    assert [x["id"] for x in games] == [g["id"]] and not games[0]["mine"]
    assert games[0]["air"] is not None

    assert api("POST", f"/games/{g['id']}/join", ev=CID)[0] == 400  # host can't join own game
    status, j = api("POST", f"/games/{g['id']}/join", ev=CID2)
    assert status == 200 and j["you_joined"] and j["spots_left"] == 1
    assert api("POST", f"/games/{g['id']}/join", ev=CID2)[0] == 400  # no double join
    status, l = api("POST", f"/games/{g['id']}/leave", ev=CID2)
    assert status == 200 and l["spots_left"] == 2
    assert "joiners" not in j and "host" not in j
    assert api("DELETE", f"/games/{g['id']}", ev=CID2)[0] == 400  # only the host can cancel
    assert api("DELETE", f"/games/{g['id']}", ev=CID)[0] == 200
    assert api("GET", "/games", {"lat": HOME[0], "lon": HOME[1]})[1] == []


def test_game_validation(api):
    base = {"activity": "football", "venue_name": "X", "lat": 28.476, "lon": 77.506, "players_needed": 2, "host_name": "A"}
    assert api("POST", "/games", body={**base, "start": iso_utc(NOW + timedelta(days=9))})[0] == 400
    assert api("POST", "/games", body={**base, "start": iso_utc(NOW + timedelta(hours=2))}, ev={"headers": {}})[0] == 400
    assert api("POST", "/games", body={**base, "start": iso_utc(NOW + timedelta(hours=2)), "booking_url": "javascript:alert(1)"})[0] == 400


def test_community_venue_shows_first(api):
    status, v = api("POST", "/venues", body={"name": "Goal Box Turf", "activities": ["football"], "lat": 28.478, "lon": 77.507, "indoor": False, "booking_url": "https://example.org/book", "price_note": "₹1200/hr"})
    assert status == 200 and "added_by" not in v
    _, body = api("GET", "/venues", {"lat": HOME[0], "lon": HOME[1], "activity": "football"})
    community = [x for x in body["venues"] if x["source"] == "community"]
    assert community and community[0]["booking_url"] == "https://example.org/book"
