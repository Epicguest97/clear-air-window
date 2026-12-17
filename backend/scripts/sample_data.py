"""Write a clearly-labelled SAMPLE store for offline development and UI work.

Station locations are approximate CPCB/DPCC sites; values are synthetic (a Delhi
winter daily cycle plus noise). Every station has source="sample" and the app shows
a "Sample data" banner, so this is never mistaken for live readings.

Usage: python3 scripts/sample_data.py store.json
"""
import json
import math
import os
import random
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from core.estimate import iso_utc  # noqa: E402
from core.profile import DEFAULT_PROFILE, IST, build_profile  # noqa: E402

SITES = [
    ("ITO", 28.6286, 77.2410, 1.10), ("Anand Vihar", 28.6508, 77.3152, 1.30),
    ("R K Puram", 28.5633, 77.1869, 1.00), ("Punjabi Bagh", 28.6740, 77.1310, 1.05),
    ("Dwarka Sector 8", 28.5710, 77.0719, 1.00), ("Jahangirpuri", 28.7328, 77.1706, 1.25),
    ("Okhla Phase 2", 28.5308, 77.2713, 1.10), ("Nehru Nagar", 28.5679, 77.2506, 1.15),
    ("IIT Delhi", 28.5450, 77.1926, 0.95), ("JLN Stadium", 28.5802, 77.2338, 1.00),
    ("Wazirpur", 28.6998, 77.1654, 1.20), ("Rohini", 28.7325, 77.1199, 1.15),
    ("Lodhi Road", 28.5918, 77.2273, 0.90), ("Mandir Marg", 28.6364, 77.2011, 0.95),
    ("Najafgarh", 28.5700, 76.9339, 0.95), ("Narela", 28.8227, 77.1020, 1.10),
    # Noida / Greater Noida: far sparser than Delhi.
    ("Knowledge Park III", 28.4728, 77.4820, 1.20), ("Knowledge Park V", 28.5571, 77.4537, 1.15),
    ("Noida Sector 62", 28.6245, 77.3577, 1.10), ("Noida Sector 125", 28.5447, 77.3231, 1.05),
    ("Noida Sector 116", 28.5697, 77.3933, 1.10), ("Noida Sector 1", 28.5898, 77.3101, 1.15),
    # Gurgaon
    ("Vikas Sadan", 28.4501, 77.0263, 1.05), ("Gurgaon Sector 51", 28.4231, 77.0719, 1.00),
    ("Teri Gram", 28.4271, 77.1462, 0.85), ("NISE Gwal Pahari", 28.4227, 77.1488, 0.85),
]
# Make the "hard part" visible: one site is silent for hours, one is frozen.
STALE = {"Rohini": 4.5, "Knowledge Park V": 3.0, "Gurgaon Sector 51": 6.0}
STUCK = {"Najafgarh"}
OFFLINE = {"Mandir Marg"}  # no recent reading at all: North Campus has nothing near


def main(path):
    rnd = random.Random(42)
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    base_level = 210
    data = {"stations": {}, "grounds": {}, "readings": {}}
    for name, lat, lon, factor in SITES:
        sid = "sample-" + name.lower().replace(" ", "-")
        lag_h = STALE.get(name, rnd.uniform(0.1, 0.8))
        if name in OFFLINE:
            lag_h = 30
        last = now - timedelta(hours=lag_h)
        readings = []
        t = last - timedelta(days=7)
        while t <= last:
            h = t.astimezone(IST).hour
            day_drift = 1 + 0.15 * math.sin(t.timestamp() / 86400 * 1.3)
            v = base_level * factor * DEFAULT_PROFILE[h] * day_drift * rnd.uniform(0.85, 1.15)
            readings.append([iso_utc(t), round(v, 1)])
            t += timedelta(hours=1)
        if name in STUCK:
            for r in readings[-8:]:
                r[1] = readings[-9][1]
        value = readings[-1][1]
        data["readings"][sid] = readings
        data["stations"][sid] = {
            "id": sid, "name": name, "lat": lat, "lon": lon, "value": value,
            "reported_at": readings[-1][0], "source": "sample", "provider": "synthetic",
            "stuck": name in STUCK, "profile": build_profile([tuple(r) for r in readings]),
            "history_points": len(readings),
        }
    with open(os.path.join(os.path.dirname(__file__), "..", "fixtures", "grounds.json")) as f:
        for g in json.load(f):
            data["grounds"][g["id"]] = g
    with open(path, "w") as f:
        json.dump(data, f)
    print(f"wrote sample store with {len(SITES)} stations to {path}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "store.json")
