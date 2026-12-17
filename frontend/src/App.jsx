import { useCallback, useEffect, useMemo, useState } from "react";
import { API_URL, deleteGround, getDashboard, saveGround } from "./api.js";
import { ageMinutes, bandFor, fmtAge } from "./format.js";
import GroundList from "./components/GroundList.jsx";
import MapView from "./components/MapView.jsx";
import WindowGrid from "./components/WindowGrid.jsx";
import StationList from "./components/StationList.jsx";
import AddGround from "./components/AddGround.jsx";

const REFRESH_MS = 5 * 60 * 1000;
const FALLBACK_REGIONS = [
  { id: "delhi", name: "Delhi" },
  { id: "greater-noida", name: "Greater Noida" },
];

function initialRegion() {
  const r = new URLSearchParams(window.location.search).get("region");
  return FALLBACK_REGIONS.some((x) => x.id === r) ? r : "delhi";
}

export default function App() {
  const [region, setRegion] = useState(initialRegion);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [outage, setOutage] = useState([]);
  const [addMode, setAddMode] = useState(false);
  const [pending, setPending] = useState(null);
  const [fetchedAt, setFetchedAt] = useState(null);
  const [nowTick, setNowTick] = useState(Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await getDashboard(region, outage);
      setData(d);
      setError(null);
      setFetchedAt(Date.now());
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [region, outage]);

  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const scaleMax = useMemo(() => {
    const highs = (data?.grounds || []).map((g) => g.estimate.high || 0);
    return Math.max(150, Math.ceil(Math.max(0, ...highs) / 50) * 50);
  }, [data]);

  function switchRegion(id) {
    if (id === region) return;
    setRegion(id);
    setSelected(null);
    setOutage([]);
    setAddMode(false);
    setPending(null);
    setData(null);
    const url = new URL(window.location.href);
    url.searchParams.set("region", id);
    window.history.replaceState(null, "", url);
  }

  const regions = data?.regions || FALLBACK_REGIONS;
  const regionName = (regions.find((r) => r.id === region) || {}).name || "";

  const toggleOutage = (id) => setOutage((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));

  async function onSaveGround(g) {
    await saveGround(g);
    setAddMode(false);
    setPending(null);
    await load();
  }

  async function onDeleteGround(g) {
    await deleteGround(g.id);
    setSelected(null);
    await load();
  }

  const newest = data?.stations?.length
    ? Math.min(...data.stations.map((s) => ageMinutes(s.reported_at, nowTick) ?? 1e9))
    : null;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><ellipse cx="16" cy="16" rx="13" ry="15" fill="#2F6B45" /><rect x="14" y="8" width="4" height="16" rx="1" fill="#E3E6E1" /></svg>
          <span>Clear Air Window</span>
        </div>
        <nav className="regions" aria-label="Area">
          {regions.map((r) => (
            <button key={r.id} className="region-btn" aria-pressed={r.id === region} onClick={() => switchRegion(r.id)}>
              {r.name}
            </button>
          ))}
        </nav>
        <p className="top__status" aria-live="polite">
          {loading && !data ? "Loading readings…" : data ? `${regionName}, newest reading ${fmtAge(newest)}` : ""}
          {data && <button className="link-btn" onClick={load} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>}
        </p>
      </header>

      {data?.data_mode === "sample" && (
        <p className="banner">Sample data: these readings are synthetic, for trying the app offline. Deploy the ingest Lambda to see live CPCB/OpenAQ readings.</p>
      )}
      {outage.length > 0 && (
        <p className="banner banner--sim">
          Simulating {outage.length} station{outage.length > 1 ? "s" : ""} going silent for 5 hours.{" "}
          <button className="link-btn" onClick={() => setOutage([])}>End simulation</button>
        </p>
      )}

      {error && (
        <div className="error-box" role="alert">
          <p>Couldn't load air-quality data{API_URL ? ` from ${API_URL}` : ""}: {error}</p>
          <button className="btn" onClick={load}>Try again</button>
        </div>
      )}

      {data && (
        <>
          <Hero rec={data.windows?.recommendation} grounds={data.grounds} />
          <main className="layout">
            <div className="col col--left">
              <GroundList
                grounds={data.grounds}
                order={data.ranking?.order}
                scaleMax={scaleMax}
                selected={selected}
                onSelect={setSelected}
                verdict={data.ranking}
                onDelete={onDeleteGround}
              />
              <div className="add-row">
                <AddGround
                  active={addMode}
                  pending={pending}
                  onStart={() => { setAddMode(true); setPending(null); }}
                  onCancel={() => { setAddMode(false); setPending(null); }}
                  onSave={onSaveGround}
                />
              </div>
            </div>
            <div className="col col--right">
              <MapView
                region={data.region}
                stations={data.stations}
                grounds={data.grounds}
                selected={selected}
                onSelect={setSelected}
                addMode={addMode}
                onPick={setPending}
                pending={pending}
                nowTick={nowTick}
              />
            </div>
          </main>
          <WindowGrid windows={data.windows} grounds={data.grounds} />
          <StationList regionName={regionName} stations={data.stations} outage={outage} onToggleOutage={toggleOutage} nowTick={nowTick} />
          <footer className="foot">
            <p>
              Readings from CPCB stations via OpenAQ and data.gov.in, collected every 15 minutes on AWS (EventBridge Scheduler, Lambda, DynamoDB).
              Estimates weight each station by distance and by how recently it reported. Projections follow each area's usual daily smog cycle; they are not a weather forecast.
              {fetchedAt && ` Loaded ${fmtAge(ageMinutes(new Date(fetchedAt).toISOString(), nowTick))}.`}
            </p>
          </footer>
        </>
      )}
    </div>
  );
}

function Hero({ rec, grounds }) {
  if (!grounds.length) {
    return (
      <section className="hero">
        <h1>Add your first ground to compare.</h1>
        <p className="hero__why">Use "Add a ground" below, then click the map where it is.</p>
      </section>
    );
  }
  if (!rec) {
    return (
      <section className="hero">
        <h1>No reliable readings near your grounds right now.</h1>
        <p className="hero__why">No station within 25 km has reported in the last 12 hours. Check again later.</p>
      </section>
    );
  }
  const [groundName, when] = rec.label.split(/, (?=today|tomorrow)/);
  const band = bandFor(rec.value);
  return (
    <section className={`hero hero--${band.key}`}>
      <h1>
        <span className="hero__ground">{groundName}</span>
        <span className="hero__when">{when}</span>
      </h1>
      <div className="hero__facts">
        <p className="hero__num">
          <b>{Math.round(rec.low)}–{Math.round(rec.high)}</b>
          <span>µg/m³ PM2.5 likely, {band.label.toLowerCase()}</span>
        </p>
        <p className="hero__advice">{rec.advice}</p>
        <p className="hero__why">{rec.reason} {closeNote(rec)}</p>
      </div>
    </section>
  );
}

function closeNote(rec) {
  if (!rec.too_close) return "";
  const self = `${rec.ground_id}|${rec.slot_key}`;
  return rec.better_data === self
    ? "It's a close call with the next-best option, but this one has more trustworthy data."
    : "It's a close call with the next-best option, which has steadier data. Either is reasonable.";
}
