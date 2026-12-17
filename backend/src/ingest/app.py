"""Ingest Lambda: run by EventBridge Scheduler every 15 minutes.

Pulls the latest PM2.5 from OpenAQ (and CPCB as a fallback), stores each reading
under the time the station measured it, and refreshes each station's hour-of-day
profile and stuck-sensor flag so the API Lambda only has to read one small table.
"""
import json
from datetime import datetime, timedelta, timezone

from core.estimate import is_stuck, iso_utc
from core.profile import build_profile
from core.repo import get_repo
from core.sources import fetch_cpcb, fetch_openaq, get_secret, merge_sources

PROFILE_DAYS = 14
STUCK_WINDOW_H = 8


def refresh_station(repo, st, now):
    """Write this run's reading and recompute derived fields. Returns the stored item."""
    repo.put_readings(st["id"], [(st["reported_at"], st["value"])])
    history = repo.get_readings(st["id"], iso_utc(now - timedelta(days=PROFILE_DAYS)))
    history.sort()
    recent_cut = iso_utc(now - timedelta(hours=STUCK_WINDOW_H))
    recent_vals = [v for ts, v in history if ts >= recent_cut]
    item = dict(st)
    item["stuck"] = is_stuck(recent_vals)
    item["profile"] = build_profile(history)
    item["history_points"] = len(history)
    item["last_ingested_at"] = iso_utc(now)
    repo.put_station(item)
    return item


def run(now=None):
    now = now or datetime.now(timezone.utc)
    repo = get_repo()
    errors = []

    openaq, cpcb = [], []
    oaq_key = get_secret("OPENAQ_API_KEY")
    if oaq_key:
        try:
            openaq = fetch_openaq(oaq_key)
        except Exception as e:
            errors.append(f"openaq: {e}")
    cpcb_key = get_secret("DATAGOV_API_KEY")
    if cpcb_key:
        try:
            cpcb = fetch_cpcb(cpcb_key)
        except Exception as e:
            errors.append(f"cpcb: {e}")

    stations = merge_sources(openaq, cpcb)
    stuck = 0
    for st in stations:
        item = refresh_station(repo, st, now)
        stuck += bool(item["stuck"])

    summary = {
        "at": iso_utc(now),
        "openaq": len(openaq),
        "cpcb": len(cpcb),
        "stations_written": len(stations),
        "stuck": stuck,
        "errors": errors,
    }
    print(json.dumps(summary))
    return summary


def handler(event, context):
    return run()
