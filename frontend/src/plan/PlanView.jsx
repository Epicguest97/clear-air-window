import { useCallback, useEffect, useState } from "react";
import { API_URL, getGames, getPlan, getVenues } from "../api.js";
import { CONFIDENCE_LABEL, bandFor, fmtAge, fmtKm } from "../format.js";
import { loadPrefs, savePrefs } from "../prefs.js";
import Setup from "./Setup.jsx";
import HourStrip from "./HourStrip.jsx";
import VenueList from "./VenueList.jsx";
import PlanMap from "./PlanMap.jsx";
import Games from "./Games.jsx";
import AddVenue from "./AddVenue.jsx";
import { LIMITS, VERDICT } from "./links.js";

const AREA = { delhi: "Delhi", "greater-noida": "Greater Noida" };

export default function PlanView() {
  const [prefs, setPrefs] = useState(loadPrefs);
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [pickMode, setPickMode] = useState(null);
  const [showUnnamed, setShowUnnamed] = useState(false);
  const [addingVenue, setAddingVenue] = useState(false);
  const [venuePoint, setVenuePoint] = useState(null);
  const [hostDraft, setHostDraft] = useState(null);
  const [venues, setVenues] = useState(null); // {venues, complete} | null while loading
  const [venuesError, setVenuesError] = useState(null);

  const update = (patch) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    savePrefs(next);
  };

  const load = useCallback(async () => {
    if (!prefs.home) return;
    setLoading(true);
    try {
      const p = await getPlan({ ...prefs.home, activity: prefs.activity, people: prefs.activity === "errands" ? 1 : prefs.people });
      setPlan(p);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [prefs.home?.lat, prefs.home?.lon, prefs.activity, prefs.people]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setTimeout(load, 250); // let the stepper settle
    return () => clearTimeout(t);
  }, [load]);

  const loadVenues = useCallback(async () => {
    if (!prefs.home) return;
    setVenues(null);
    setVenuesError(null);
    try {
      setVenues(await getVenues({ ...prefs.home, activity: prefs.activity }));
    } catch (e) {
      setVenuesError(e.message);
    }
  }, [prefs.home?.lat, prefs.home?.lon, prefs.activity]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadVenues();
  }, [loadVenues]);

  const venueList = venues?.venues || [];

  async function refreshGames() {
    const games = await getGames({ ...prefs.home, activity: prefs.activity });
    setPlan((p) => ({ ...p, games }));
  }

  function onPick(pt) {
    if (pickMode === "home") update({ home: { ...pt, label: "A spot on the map" } });
    if (pickMode === "venue") setVenuePoint(pt);
    if (pickMode === "game") setHostDraft((d) => ({ ...(d || {}), ...pt }));
    setPickMode(null);
  }

  const best = plan?.best_windows?.[0];
  const area = AREA[plan?.location?.region] || "";

  return (
    <div className="view">
      <Setup prefs={prefs} onChange={update} pickMode={pickMode} setPickMode={setPickMode} />

      {!prefs.home && (
        <section className="hero hero--intro">
          <h1>When and where to step out in the smog.</h1>
          <p className="hero__why">
            Tell it where you are and what you're planning. It checks the nearest air-quality stations, says how far to trust them,
            and finds the cleanest hour, places to play, and people to play with. Covers Delhi, Noida and Greater Noida.
          </p>
          <div className="intro-map"><PlanMap home={null} venues={[]} games={[]} pickMode="home" onPick={(pt) => update({ home: { ...pt, label: "A spot on the map" } })} /></div>
        </section>
      )}

      {error && (
        <div className="error-box" role="alert">
          <p>{error}</p>
          {!API_URL ? null : <button className="btn" onClick={load}>Try again</button>}
        </div>
      )}

      {prefs.home && !plan && loading && <p className="loading">Checking the air near you…</p>}

      {plan && prefs.home && (
        <>
          <Answer plan={plan} best={best} loading={loading} />
          <section className="panel outlook" aria-labelledby="outlook-h">
            <header className="panel__head">
              <h2 id="outlook-h">Next 24 hours near you</h2>
              <p className="panel__sub">
                PM2.5 in µg/m³. The blur is uncertainty: it grows with distance to the nearest station, how old its reading is, and how far ahead the hour is.
                {" "}{CONFIDENCE_LABEL[plan.here.confidence]}: {plan.here.confidence_reason}
              </p>
            </header>
            <HourStrip hourly={plan.hourly} best={best} limits={LIMITS[plan.activity.intensity]} />
            {plan.best_windows.length > 1 && (
              <p className="also">
                {plan.best_windows[1].verdict === "avoid" ? "Next least smoggy:" : "Other good windows:"}{" "}
                {plan.best_windows.slice(1).map((w, i) => (
                  <span key={w.start}>{i > 0 && ", "}{w.day.toLowerCase()} {w.label} (up to {Math.round(w.high)})</span>
                ))}
              </p>
            )}
          </section>

          <div className="layout">
            <div className="col col--left">
              {addingVenue && (
                <AddVenue
                  activity={prefs.activity}
                  point={venuePoint}
                  onNeedPoint={() => setPickMode("venue")}
                  onCancel={() => { setAddingVenue(false); setVenuePoint(null); setPickMode(null); }}
                  onDone={async () => { setAddingVenue(false); setVenuePoint(null); await loadVenues(); }}
                />
              )}
              <VenueList
                loading={!venues && !venuesError}
                error={venuesError}
                onRetry={loadVenues}
                incomplete={venues?.complete === false}
                venues={venueList}
                activity={plan.activity}
                areaName={area}
                selected={selected}
                onSelect={setSelected}
                showUnnamed={showUnnamed}
                setShowUnnamed={setShowUnnamed}
                onAddVenue={() => { setAddingVenue(true); setPickMode("venue"); }}
                onHostHere={(v) => {
                  setHostDraft({ venue_name: v.name, venue_id: v.id, lat: v.lat, lon: v.lon, booking_url: v.booking_url || "" });
                  document.getElementById("games-h")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              />
            </div>
            <div className="col col--right">
              <PlanMap
                home={prefs.home}
                venues={showUnnamed ? venueList : venueList.filter((v) => v.named || v.source === "community")}
                games={plan.games}
                selected={selected}
                onSelect={setSelected}
                pickMode={pickMode}
                onPick={onPick}
                pendingPoint={pickMode === "venue" || addingVenue ? venuePoint : null}
              />
            </div>
          </div>

          {plan.activity.key !== "errands" && (
            <Games
              games={plan.games}
              activity={plan.activity}
              hostDraft={hostDraft}
              setHostDraft={setHostDraft}
              defaultStart={best?.start}
              defaultNeeded={plan.group?.short_by || 2}
              point={prefs.home}
              onNeedPoint={() => setPickMode("game")}
              onChanged={refreshGames}
            />
          )}

          <footer className="foot">
            <p>
              Air data: CPCB stations via OpenAQ and data.gov.in, collected every 15 minutes. Venues: OpenStreetMap contributors plus places added by players.
              Projections follow each area's usual daily smog cycle and are not a weather forecast. Health guidance is general, not medical advice.
              Your location stays in this browser; requests use it rounded to about 100 m.
            </p>
          </footer>
        </>
      )}
    </div>
  );
}

function Answer({ plan, best, loading }) {
  const a = plan.activity;
  const now = plan.right_now;
  const nowVd = now ? VERDICT[now.verdict] : null;
  const isErrand = a.key === "errands";
  const what = isErrand ? "step out" : a.key === "run" ? "run" : `play ${a.label.toLowerCase().replace(" / turf", "")}`;

  if (!best) {
    return (
      <section className="hero">
        <h1>No reliable air readings near you right now.</h1>
        <p className="hero__why">No station within 25 km has reported in the last 12 hours. Try again later, or pick another area.</p>
      </section>
    );
  }
  const band = bandFor(best.value);
  return (
    <section className={`hero hero--${band.key} ${loading ? "is-loading" : ""}`} aria-live="polite">
      <h1>
        <span className="hero__ground">{best.verdict === "avoid" ? `Least smoggy time to ${what}` : `Best time to ${what}`}</span>
        <span className="hero__when">{best.now ? "right now" : `${best.day.toLowerCase()} ${best.label}`}</span>
      </h1>
      <div className="hero__facts">
        <p className="hero__num">
          <b>{Math.round(best.low)}–{Math.round(best.high)}</b>
          <span>µg/m³ PM2.5 likely, {band.label.toLowerCase()}</span>
        </p>
        <p className="hero__advice">{best.advice}</p>
        {nowVd && !best.now && (
          <p className="hero__why">
            Right now: <span className={`verdict-chip verdict-chip--${nowVd.cls}`}>{nowVd.label}</span> up to {Math.round(now.high)}.{now.advice !== best.advice ? ` ${now.advice}` : ""}
          </p>
        )}
        {plan.tip && <p className="hero__tip">{plan.tip}</p>}
        {plan.group?.text && <p className="hero__why">{plan.group.text}</p>}
        {plan.here.contributors?.[0] && (
          <p className="hero__why">
            Nearest reading: {plan.here.contributors[0].name}, {fmtKm(plan.here.contributors[0].distance_km)} away, {fmtAge(plan.here.contributors[0].age_min)}.
          </p>
        )}
      </div>
    </section>
  );
}
