import { useCallback, useEffect, useMemo, useState } from "react";
import { API_URL, deleteGround, getDashboard, saveGround } from "./api.js";
import { ageMinutes, bandFor, fmtAge } from "./format.js";
import GroundList from "./components/GroundList.jsx";
import GroundsMap from "./components/GroundsMap.jsx";
import { Footer } from "./plan/PlanView.jsx";
import WindowGrid from "./components/WindowGrid.jsx";
import StationList from "./components/StationList.jsx";
import AddGround from "./components/AddGround.jsx";
import MapSheet from "./components/MapSheet.jsx";

const REFRESH_MS = 5 * 60 * 1000;
const FALLBACK_REGIONS = [
  { id: "delhi", name: "Delhi" },
  { id: "noida", name: "Noida" },
  { id: "greater-noida", name: "Greater Noida" },
  { id: "gurgaon", name: "Gurgaon" },
  { id: "faridabad", name: "Faridabad" },
];

function initialRegion() {
  const r = new URLSearchParams(window.location.search).get("region");
  return FALLBACK_REGIONS.some((x) => x.id === r) ? r : "delhi";
}

export default function GroundsView() {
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
    <div className="split split--wide">
      <div className="split__panel">
        <section className="ask" aria-label="Area">
          <div className="intro">
            <h1>Compare your campus grounds.</h1>
            <p>For a captain choosing where and when to run practice. Each ground's estimate is weighted by how close and how fresh its stations are, so a ground with only distant readings gets a wider range.</p>
          </div>
          <div className="seg seg--wrap" role="radiogroup" aria-label="Area">
            {regions.map((r) => (
              <button key={r.id} type="button" role="radio" className="seg__opt" aria-checked={r.id === region} onClick={() => switchRegion(r.id)}>
                {r.name}
              </button>
            ))}
          </div>
          <p className="field__hint" aria-live="polite">
            {loading && !data ? "Loading readings…" : data ? `Newest reading in ${regionName}: ${fmtAge(newest)}. ` : ""}
            {data && <button className="text-btn" onClick={load} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>}
          </p>
        </section>

        {data?.data_mode === "sample" && (
          <p className="notice">Sample data: these readings are synthetic, for trying the app offline.</p>
        )}
        {outage.length > 0 && (
          <p className="notice notice--warn">
            Simulating {outage.length} station{outage.length > 1 ? "s" : ""} going silent for 5 hours.{" "}
            <button className="text-btn" onClick={() => setOutage([])}>End simulation</button>
          </p>
        )}

        {error && (
          <div className="alert" role="alert">
            <p>Couldn't load air-quality data{API_URL ? ` from ${API_URL}` : ""}: {error}</p>
            <button className="btn btn--line" onClick={load}>Try again</button>
          </div>
        )}

        {data && (
          <>
            <Hero rec={data.windows?.recommendation} grounds={data.grounds} />
            {data.grounds.length > 0 && (
              <GroundList
                grounds={data.grounds}
                order={data.ranking?.order}
                scaleMax={scaleMax}
                selected={selected}
                onSelect={setSelected}
                verdict={data.ranking}
                onDelete={onDeleteGround}
              />
            )}
            <div className="add-row">
              <AddGround
                active={addMode}
                pending={pending}
                onStart={() => { setAddMode(true); setPending(null); }}
                onCancel={() => { setAddMode(false); setPending(null); }}
                onSave={onSaveGround}
              />
            </div>
            {data.grounds.length > 0 && <WindowGrid windows={data.windows} grounds={data.grounds} />}
            <StationList regionName={regionName} stations={data.stations} outage={outage} onToggleOutage={toggleOutage} nowTick={nowTick} />
            <Footer />
          </>
        )}
      </div>
      <MapSheet picking={addMode && !pending} onCancelPick={() => { setAddMode(false); setPending(null); }}>
        {data ? (
          <GroundsMap
            region={data.region}
            stations={data.stations}
            grounds={data.grounds}
            selected={selected}
            onSelect={setSelected}
            addMode={addMode}
            onPick={setPending}
            pending={pending}
          />
        ) : <div className="airmap airmap--blank" />}
      </MapSheet>
    </div>
  );
}

function Hero({ rec, grounds }) {
  if (!grounds.length) {
    return (
      <section className="answer answer--empty">
        <h2 className="answer__lead">Add your first ground to compare.</h2>
        <p className="answer__advice">Use "Add a ground" below, then tap the map where it is.</p>
      </section>
    );
  }
  if (!rec) {
    return (
      <section className="answer answer--empty">
        <h2 className="answer__lead">No reliable readings near your grounds right now.</h2>
        <p className="answer__advice">No station within 25 km has reported in the last 12 hours. Check again later.</p>
      </section>
    );
  }
  const [groundName, when] = rec.label.split(/, (?=today|tomorrow)/);
  const band = bandFor(rec.value);
  return (
    <section className="answer" aria-labelledby="g-answer-h">
      <h2 id="g-answer-h" className="answer__lead">Best place and time for practice</h2>
      <p className="answer__ground">{groundName}</p>
      <p className="answer__time"><span className="score score--md">{when}</span></p>
      <p className="answer__air">
        <i className={`swatch fill--${band.key}`} />
        <span><b>{Math.round(rec.low)}–{Math.round(rec.high)}</b> µg/m³ PM2.5 likely, {band.label.toLowerCase()}</span>
      </p>
      <p className="answer__advice">{rec.advice}</p>
      <p className="field__hint">{rec.reason} {closeNote(rec)}</p>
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
