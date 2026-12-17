# Clear Air Window

When and where to step out during winter smog in Delhi, Noida and Greater Noida.

Tell it where you are, what you want to do (football on a turf, cricket, badminton, a run, or just groceries) and how many of you there are. It answers:

- **When:** the cleanest hour or window in the next 24 h for that activity, with an honest uncertainty range.
- **Where:** places near you to do it, with the air at each, indoor options flagged, and links to book, call or get directions.
- **Who:** open games nearby that need players, and a way to post your own ("5-a-side at 6 PM, need 2").

There's also a **campus grounds** view for a cricket captain comparing their own grounds (the original hackathon brief).

Built for WeMakeDevs × AWS Winter Hacks (Dec 17–20, 2026).

## The problem

In December, Delhi's PM2.5 regularly sits in the "very poor" to "severe" range. A captain with three grounds across campus has to decide where and when to run nets. Public stations exist, but:

- One ground has a CPCB station next door; another's nearest station is 6 km away.
- Stations go silent for hours, or freeze on one number.
- A raw "nearest station" number treats a 5-hour-old reading from across town as if it were as good as a fresh one next door.

**The hard part:** making a fair comparison when the evidence behind each ground is very different in quality.

## How it works

### Trust-weighted estimates (`backend/src/core/estimate.py`)

For each ground, every station within 25 km that reported in the last 12 h contributes, weighted by:

- **distance**: `1 / (1 + (d / 2 km)²)`, so a station next door dominates
- **staleness**: `exp(-age / 3 h)`, so a 6-hour-old reading counts about 13%

The estimate is the weighted mean. The **uncertainty band** combines a 10% sensor error, a penalty that grows with the effective distance and age of the evidence, and the disagreement between stations. A ground with only far or stale readings gets a wide band, not a falsely precise number.

Each ground gets a confidence label: **close, fresh reading** (a station within 2 km that reported in the last hour), **nearby readings**, or **distant or old readings** (nothing within 8 km, or nothing fresher than 4 h).

Grounds and slots are ranked by the **worst plausible value** (top of the band), because a captain protecting players cares about the worst case. When the top two bands overlap heavily, the app says **"too close to call"** and names the option with more trustworthy data.

Sensor hygiene: negative values, values above 999, and sensors stuck on one value for 6+ hours are excluded.

### Practice slots (`backend/src/core/profile.py`)

Delhi winter smog has a strong daily cycle: it builds overnight under the inversion and thins out mid-afternoon. Each station's **hour-of-day profile** is learned from its last 14 days of readings, blended per ground by the same trust weights, and used to project the current estimate onto upcoming slots (6–8 AM, 7–9 AM, 3–5 PM, 4–6 PM today and tomorrow). Projected slots get wider bands, and wider still the further ahead they are. This is a projection from the usual cycle, not a weather forecast.

### Two regions, one deployment

**Delhi** has a dense network of CPCB/DPCC stations. **Greater Noida** has only a few (Knowledge Park III and V, plus Noida's sites to the north-west). So in Greater Noida a ground like Sharda University sits 120 m from a station and gets a tight band, while Galgotias, 13 km from the nearest station, gets a much wider one. One ingest collects stations for both regions. The app switches between them with a toggle (or `?region=greater-noida`), and a new ground is assigned to the nearest region automatically.

### Plan an outing (the main screen)

1. **You:** "Use my location", pick an area, or click the map. The location stays in your browser; the API gets it rounded to about 100 m.
2. **Activity and group size.** Intensity changes the limits: a footballer sprinting breathes far more air than someone walking to the shop, so "fine" is ≤60 µg/m³ for football or running, ≤90 for badminton and ≤120 for errands (`backend/src/core/activities.py`). Group size gets practical advice, e.g. "5-a-side needs 10. You're 1 short. Post a game below to find players", or "6 people: 2 courts for doubles".
3. **Answer:** "Best time to play football: tomorrow 2–3 PM", with the likely range and plain advice. When every hour is bad, it says "least smoggy time" and points to indoor venues instead of pretending.
4. **24-hour strip:** each hour's likely range drawn as haze, with the activity's limits marked and the best window outlined.
5. **Places near you** (`backend/src/core/venues.py`): sports pitches, sports centres, parks and grocery shops from **OpenStreetMap**, plus places **added by players** with their booking link, phone and price. They're ranked by air at the venue now, then by whether you can book them, then distance. Links: Book, Website, Call, Directions, or "Find booking" (a web search) when OSM has no contact. Courts that look private (societies, campuses) are flagged, and unnamed ones are hidden by default.
6. **Open games** (`backend/src/api/plan.py`): post a game at a venue and time with the number of players needed. Others within 15 km see it, along with the projected air for that place and hour, and tap "I'm in". There are no accounts: a random id in your browser stops double-joins and lets you cancel your own game. Games expire automatically (DynamoDB TTL).

### Campus grounds view

- A one-line recommendation, for example "IIT Delhi cricket ground, tomorrow 3–5 PM", with the likely PM2.5 range and plain practice advice ("Light nets only, and skip fitness work").
- Grounds compared on one shared scale. The **blur** around each bar is the uncertainty.
- A map. Selecting a ground draws lines to the stations behind its estimate, thicker for stations that carry more weight and dashed for stale ones.
- "Based on" tables: each station's distance, **when it last reported**, its value and its weight.
- A ground × slot grid coloured by worst likely PM2.5.
- **When each station last reported**: every station with its last report time, flagged when silent or stuck.
- **Simulate outage**: take a station offline for 5 hours and watch the nearby grounds' bands widen and their ranking change.
- Add a ground by clicking the map.

## Architecture: where AWS fits

```
EventBridge Scheduler ── every 15 min ──> Lambda: ingest (Python 3.12)
                                            │  OpenAQ v3 (CPCB/DPCC stations)  ── primary
                                            │  data.gov.in CPCB feed            ── fallback, cross-check
                                            ▼
                                         DynamoDB
                                           Stations  latest value, reported_at, stuck flag, hour-of-day profile
                                           Readings  (station_id, ts) history, 14-day TTL
                                           Grounds   captain's grounds
                                            ▲
Amplify Hosting (React + Vite + Leaflet) ──> Lambda: api (Function URL)
                                              /plan /venues /games /dashboard /grounds
                                              │
                                              ├─ OpenStreetMap Overpass (venues, cached per ~11 km cell for 7 days)
                                              └─ DynamoDB: VenueCells, Venues (player-added), Games (TTL)
```

- **EventBridge Scheduler** runs ingestion every 15 minutes with no server to manage.
- **Lambda** fetches and normalises the readings, stores them under the time the *station* measured them (not when we fetched them), and precomputes stuck flags and daily profiles. A second Lambda serves the API.
- **DynamoDB** holds station state, reading history (with TTL so it cleans itself up), grounds, cached OpenStreetMap venues, player-added venues, and open games (TTL removes them a few hours after they end). Joining a game is an atomic conditional update, so two people can't take the last spot.
- **Amplify Hosting** builds and serves the frontend from this repo (`amplify.yml`).
- **SSM Parameter Store** holds the API keys as SecureStrings.
- Infrastructure is defined in **AWS SAM** (`backend/template.yaml`), region `ap-south-1`.

## Run it locally (no AWS needed)

```bash
# backend: sample data + local API on :8787
cd backend
python3 scripts/sample_data.py store.json          # synthetic, clearly labelled "Sample data" in the UI
STORE=file STORE_PATH=store.json python3 scripts/local_api.py

# frontend: on :5173
cd frontend
cp .env.example .env.local                         # VITE_API_URL=http://localhost:8787
npm install && npm run dev
```

Local run with live data instead:

```bash
cd backend
export OPENAQ_API_KEY=... DATAGOV_API_KEY=...
python3 scripts/check_sources.py                   # sanity-check both feeds
STORE=file STORE_PATH=store.json python3 scripts/seed.py --days 7   # grounds + 7-day backfill + one ingest
```

Tests: `cd backend && python3 -m pytest -q tests`

## Deploy to AWS

Prerequisites: AWS CLI v2 and SAM CLI (`brew install awscli aws-sam-cli`), with credentials configured.

```bash
# 1. API keys into Parameter Store
aws ssm put-parameter --region ap-south-1 --type SecureString --name /clear-air/openaq-key  --value "$OPENAQ_API_KEY"
aws ssm put-parameter --region ap-south-1 --type SecureString --name /clear-air/datagov-key --value "$DATAGOV_API_KEY"

# 2. Backend
cd backend
sam build
sam deploy --guided --region ap-south-1 --stack-name clear-air-window   # note the outputs

# 3. Seed grounds + 7 days of history into DynamoDB (table names from the outputs)
pip3 install boto3
export AWS_REGION=ap-south-1 STORE=dynamo \
  STATIONS_TABLE=... READINGS_TABLE=... GROUNDS_TABLE=... OPENAQ_API_KEY=...
python3 scripts/seed.py --days 7

# 4. Frontend: Amplify console → Host web app → connect this repo.
#    amplify.yml is picked up automatically. Set the environment variable
#    VITE_API_URL to the ApiUrl output (no trailing slash needed).
```

## Limits and honesty notes

- **No live slot availability.** Turf booking platforms don't offer public APIs, so the app links out to book rather than showing free slots.
- **OpenStreetMap coverage is thin** for commercial turfs in NCR. Many listed courts sit inside campuses or housing societies, so those are flagged. Player-added venues fill the gap.
- **Player content is unmoderated.** Mitigations: length limits, https-only links, no phone numbers in game posts, at most 5 upcoming games per device, and automatic expiry. A real launch would need reporting and moderation.
- "Indoor" is only claimed when OSM marks a venue as a building or covered. Big sports complexes show "may have indoor halls".

- The projection assumes tomorrow's daily cycle looks like the recent ones. A western disturbance or a rain spell will break it. The widening bands are there to say so.
- The CPCB feed's values are used as published. When OpenAQ and CPCB both cover a site, the fresher reading wins and the other is kept as a cross-check.
- Ground locations in `backend/fixtures/grounds.json` (5 in Delhi, 6 in Greater Noida) are approximate. Captains can add their own.
- The tuning constants (distance and staleness scales, error penalties) are reasonable defaults, not calibrated against reference monitors.

## AI tools used

Built with help from **Claude Code** (Anthropic), which was used for planning, writing code, tests and this writeup. All of it was reviewed and run by the team.

## Credits

Air-quality data: [OpenAQ](https://openaq.org) (CC BY 4.0) and CPCB via [data.gov.in](https://data.gov.in) (GODL-India). Map data © OpenStreetMap contributors. Map library: Leaflet (BSD-2).
