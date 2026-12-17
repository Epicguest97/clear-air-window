"""Seed grounds and backfill station history, then run one ingest.

Works against DynamoDB (set STATIONS_TABLE / READINGS_TABLE / GROUNDS_TABLE, which
`sam deploy` prints as outputs) or a local file (STORE=file STORE_PATH=store.json).
Needs OPENAQ_API_KEY (and optionally DATAGOV_API_KEY) in the environment.

  python3 scripts/seed.py --days 7
"""
import argparse
import json
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from core.repo import get_repo  # noqa: E402
from core.sources import OpenAQ  # noqa: E402
from ingest.app import run  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=7)
    ap.add_argument("--skip-backfill", action="store_true")
    args = ap.parse_args()
    repo = get_repo()

    with open(os.path.join(os.path.dirname(__file__), "..", "fixtures", "grounds.json")) as f:
        for g in json.load(f):
            repo.put_ground(g)
            print("ground", g["id"])

    key = os.environ.get("OPENAQ_API_KEY")
    if key and not args.skip_backfill:
        client = OpenAQ(key)
        until = datetime.now(timezone.utc)
        since = until - timedelta(days=args.days)
        locs = client.pm25_locations()
        print(f"backfilling {len(locs)} OpenAQ locations, {args.days} days (about 1 request/second)")
        for i, loc in enumerate(locs, 1):
            try:
                rows = client.hourly(loc["sensor_id"], since, until)
            except Exception as e:
                print(f"  {loc['name']}: failed ({e})")
                continue
            repo.put_readings(f"oaq-{loc['location_id']}", rows)
            print(f"  [{i}/{len(locs)}] {loc['name']}: {len(rows)} hours")

    print(json.dumps(run(), indent=2))

    # Warm the OpenStreetMap venue cache around each region so first visitors don't wait.
    from core.regions import REGIONS
    from core.venues import load_osm

    for r in REGIONS.values():
        venues, ok = load_osm(repo, *r["center"], 12)
        print(f"venues near {r['name']}: {len(venues)}{'' if ok else ' (some cells failed; they will be fetched on first visit)'}")


if __name__ == "__main__":
    main()
