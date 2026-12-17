"""Quick check that both data sources answer for Delhi NCR. Prints counts and a few rows.

  OPENAQ_API_KEY=... DATAGOV_API_KEY=... python3 scripts/check_sources.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from core.sources import fetch_cpcb, fetch_openaq, merge_sources  # noqa: E402

oaq = fetch_openaq(os.environ["OPENAQ_API_KEY"], max_locations=5) if os.environ.get("OPENAQ_API_KEY") else []
print(f"OpenAQ (first 5 locations): {len(oaq)}")
for s in oaq:
    print("  ", s["id"], s["name"], s["value"], s["reported_at"])
cp = fetch_cpcb(os.environ["DATAGOV_API_KEY"]) if os.environ.get("DATAGOV_API_KEY") else []
print(f"CPCB stations in NCR: {len(cp)}")
for s in cp[:5]:
    print("  ", s["id"], s["name"], s["value"], s["reported_at"])
print(f"merged: {len(merge_sources(oaq, cp))}")
