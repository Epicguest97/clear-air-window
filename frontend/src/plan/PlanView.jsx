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
      const p = await getPlan({ ...prefs.home, activity: prefs.activity, people: prefs.activity === "errands" ? 1 : prefs.people, when: prefs.when || [] });
      setPlan(p);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [prefs.home?.lat, prefs.home?.lon, prefs.activity, prefs.people, (prefs.when || []).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const area = plan?.location?.region_name || "";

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
            <p className="also">
              {plan.projection_shape === "forecast"
                ? "Later hours follow the CAMS PM2.5 forecast (via Open-Meteo), blended with this area's usual daily cycle."
                : plan.projection_shape === "learned"
                ? "Later hours follow this area's usual daily smog cycle, learned from the last two weeks."
                : "Later hours follow a typical Delhi winter daily cycle (not enough local history yet)."}
              {plan.weather_source === "typical" && " Weather forecast unavailable, so fog, cold and daylight use a typical December day."}
            </p>
            {plan.best_windows.length > 1 && (
              <p className="also">
                {plan.best_windows[1].verdict === "avoid" ? "Next best:" : "Other good windows:"}{" "}
                {plan.best_windows.slice(1).map((w, i) => (
                  <span key={w.start}>{i > 0 && ", "}{w.day.toLowerCase()} {w.label} (score {Math.round(w.score)}{w.penalties.length ? `; ${w.penalties.join(", ")}` : ""})</span>
                ))}
              </p>
            )}
            <HowWePick plan={plan} best={best} />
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
    const ex = plan.excluded || {};
    const noData = plan.here.value == null;
    return (
      <section className="hero">
        <h1>{noData ? "No reliable air readings near you right now." : `No ${a.label.toLowerCase()} window fits in the next 24 hours.`}</h1>
        <p className="hero__why">
          {noData
            ? "No station within 25 km has reported in the last 12 hours. Try again later, or pick another area."
            : ex.daylight && plan.criteria?.dark === "exclude"
            ? `${a.label} needs daylight, and none of your chosen times has ${a.duration_h} hours of it. Sunset is around 5:30 PM in December. Try adding afternoon.`
            : "None of the times you picked work. Try adding another part of the day."}
        </p>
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
        <WhyThisTime best={best} cleanest={plan.cleanest_window} activity={a} />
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

const PART_LABEL = { air: "Air", cold: "Cold", fog: "Fog", dark: "After dark", rain: "Rain", traffic: "Rush hour", crowd: "Busy shops" };

function fmtVis(m) {
  if (m == null) return null;
  return m < 1000 ? `${Math.round(m / 10) * 10} m visibility (fog)` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km visibility`;
}

function WhyThisTime({ best, cleanest, activity }) {
  const parts = Object.entries(best.parts).filter(([k, v]) => k === "air" || v > 0);
  const wx = best.weather || {};
  const differs = cleanest && cleanest.start !== best.start;
  return (
    <div className="why">
      <p className="why__line">
        <b>Score {Math.round(best.score)}</b> (lower is better):{" "}
        {parts.map(([k, v], i) => <span key={k}>{i > 0 && " + "}{PART_LABEL[k]} {Math.round(v)}</span>)}
        {wx.temp_c != null && <>. Around {Math.round(wx.temp_c)}°C{wx.min_visibility_m != null && `, ${fmtVis(wx.min_visibility_m)}`}.</>}
      </p>
      <p className="why__line">
        You'd breathe in about <b>{best.dose_ug.toLocaleString()} µg</b> of PM2.5 over {activity.duration_h} h of {activity.label.toLowerCase()} at the worst likely level.
      </p>
      {differs && (
        <p className="why__line">
          The cleanest air is {cleanest.day.toLowerCase()} {cleanest.label} (up to {Math.round(cleanest.high)}), but it scores worse for {activity.label.toLowerCase()} because of {cleanest.penalties.join(" and ") || "the other factors"}.
        </p>
      )}
    </div>
  );
}

function HowWePick({ plan, best }) {
  const c = plan.criteria || {};
  const [fine] = plan.limits || [60];
  return (
    <details className="how">
      <summary>How the best time is picked for {plan.activity.label.toLowerCase()}</summary>
      <p>Every possible {plan.activity.duration_h}-hour window gets a score. Lowest wins:</p>
      <ul>
        <li><b>Air</b> = 100 × worst likely PM2.5 ÷ {fine} (the "fine" level for {plan.activity.intensity}-intensity activity). This dominates.</li>
        <li><b>Cold</b> = 4 per °C below {c.cold_min_c}°C. Cold dry air tightens airways during hard exercise.</li>
        <li><b>Fog</b> = {Math.round(60 * c.fog_weight)} × share of hours under 1 km visibility (+{Math.round(20 * c.fog_weight)} for 1–2 km).{c.fog_weight >= 0.8 ? " You can't track a ball or be seen on the road in fog." : ""}</li>
        <li><b>After dark</b> = {c.dark === "exclude" ? "not allowed: needs daylight." : `${c.dark} × share of the window after sunset${c.dark <= 8 ? " (most turfs and courts are lit)." : "."}`}</li>
        <li><b>Rain</b> = 40 × share of rainy hours.</li>
        <li><b>Rush hour</b> = {Math.round(15 * c.traffic_weight)} × share of weekday hours in 8–10 AM or 5–8 PM, when roadside PM2.5 spikes.</li>
        {c.crowd && <li><b>Busy shops</b> = 10 × share of hours in 6–9 PM.</li>}
      </ul>
      <p>
        Breathing rate for {plan.activity.label.toLowerCase()}: about {c.ventilation_m3h} m³ of air an hour (walking is about 1.2, sprinting sports about 3).
        That's why the same air is a bigger deal for football than for a grocery run.
        {best && ` In ${best.day.toLowerCase()}'s ${best.label} window that's ${best.dose_ug.toLocaleString()} µg.`}
      </p>
    </details>
  );
}
