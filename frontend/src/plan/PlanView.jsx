import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API_URL, getPlan, getVenues } from "../api.js";
import { CONFIDENCE_LABEL, bandFor, fmtAge, fmtKm } from "../format.js";
import { ACTIVITIES, WHEN, loadPrefs, readSharedPlan, savePrefs, sharedPlanUrl } from "../prefs.js";
import { planShareText, useShare, whatsappUrl } from "../share.js";
import PlaceSearch from "../PlaceSearch.jsx";
import AirMap, { HazeLegend, esc } from "../map/AirMap.jsx";
import useStations from "../map/useStations.js";
import MapSheet from "../components/MapSheet.jsx";
import { ActivityIcon, ActivityPicker, HealthPicker, PeopleStepper, WhenPicker } from "./Controls.jsx";
import SkyBand from "./SkyBand.jsx";
import VenueList from "./VenueList.jsx";
import SavedPlaces from "./SavedPlaces.jsx";
import DaysOutlook from "./DaysOutlook.jsx";
import { VERDICT } from "./links.js";

const LAST_PLAN = "caw.lastPlan";

function initialState() {
  const shared = readSharedPlan();
  if (shared) {
    // Show the shared plan, but don't let it replace this browser's own starting point.
    const url = new URL(window.location.href);
    for (const k of ["at", "a", "n", "w", "s", "l"]) url.searchParams.delete(k);
    window.history.replaceState(null, "", url);
  }
  return { shared: !!shared, prefs: shared ? { ...loadPrefs(), ...shared } : loadPrefs() };
}

export default function PlanView({ onGroup }) {
  const [init] = useState(initialState);
  const [prefs, setPrefs] = useState(init.prefs);
  const [viaLink, setViaLink] = useState(init.shared);
  const [plan, setPlan] = useState(null);
  const [staleAt, setStaleAt] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [picking, setPicking] = useState(false);
  const [showUnnamed, setShowUnnamed] = useState(false);
  const [venues, setVenues] = useState(null);
  const [venuesError, setVenuesError] = useState(null);
  const [editing, setEditing] = useState(() => !init.prefs.home);
  const [hovered, setHovered] = useState(null);
  const stations = useStations();
  const sensitive = prefs.health === "sensitive";

  const update = (patch) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (patch.home) setViaLink(false);
    // While looking at a shared plan, keep this browser's own starting point saved.
    savePrefs(viaLink && !patch.home ? { ...next, home: loadPrefs().home } : next);
  };

  const people = prefs.activity === "errands" ? 1 : prefs.people;
  const planKey = prefs.home ? JSON.stringify([prefs.home.lat.toFixed(3), prefs.home.lon.toFixed(3), prefs.activity, people, prefs.when || [], sensitive]) : "";

  const load = useCallback(async () => {
    if (!prefs.home) return;
    setLoading(true);
    try {
      const p = await getPlan({ ...prefs.home, activity: prefs.activity, people, when: prefs.when || [], sensitive });
      setPlan(p);
      setError(null);
      setStaleAt(null);
      try { localStorage.setItem(LAST_PLAN, JSON.stringify({ key: planKey, at: Date.now(), plan: p })); } catch { /* storage full */ }
    } catch (e) {
      const last = readLastPlan();
      if (last?.key === planKey) {
        // Offline or the API is down: show the last answer for this exact question, clearly dated.
        setPlan(last.plan);
        setStaleAt(last.at);
        setError(null);
      } else {
        setError(e.message);
        setPlan(null);
      }
    } finally {
      setLoading(false);
    }
  }, [planKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const loadVenues = useCallback(async () => {
    if (!prefs.home) return;
    setVenues(null);
    setVenuesError(null);
    try {
      setVenues(await getVenues({ ...prefs.home, activity: prefs.activity, sensitive }));
    } catch (e) {
      setVenuesError(e.message);
    }
  }, [prefs.home?.lat, prefs.home?.lon, prefs.activity, sensitive]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadVenues(); }, [loadVenues]);

  const venueList = venues?.venues || [];
  const shownVenues = showUnnamed ? venueList : venueList.filter((v) => v.named || v.source === "community");

  function setHome(pt) {
    update({ home: pt });
    setSelected(null);
    setEditing(false);
  }

  function onPick(pt) {
    if (picking) setHome({ ...pt, label: "A spot on the map" });
    setPicking(false);
  }

  const markers = useMemo(() => {
    const out = [];
    for (const v of shownVenues) {
      const isSel = v.id === selected;
      const isHover = v.id === hovered;
      const vd = v.air?.indoor === true ? "indoor" : v.air?.verdict || "unknown";
      out.push({
        key: `v-${v.id}`, lat: v.lat, lon: v.lon, z: isSel ? 40 : isHover ? 35 : 10, title: v.name, onClick: () => setSelected(isSel ? null : v.id),
        html: `<span class="pin-v pin-v--${vd} ${isSel ? "is-sel" : ""} ${isHover ? "is-hover" : ""}"><i></i><b>${esc(v.name)}</b></span>`,
      });
    }
    if (prefs.home) out.push({ key: "home", lat: prefs.home.lat, lon: prefs.home.lon, z: 50, html: `<span class="pin-you">You</span>` });
    return out;
  }, [shownVenues, prefs.home, selected, hovered]); // eslint-disable-line react-hooks/exhaustive-deps

  const selVenue = venueList.find((v) => v.id === selected);
  const fit = prefs.home ? (selVenue ? [[prefs.home.lat, prefs.home.lon], [selVenue.lat, selVenue.lon]] : [[prefs.home.lat, prefs.home.lon]]) : null;
  const links = selVenue && prefs.home ? [{ from: [prefs.home.lat, prefs.home.lon], to: [selVenue.lat, selVenue.lon], dashed: true, width: 2.5 }] : [];

  const best = plan?.best_windows?.[0];
  const area = plan?.location?.region_name || "";

  return (
    <div className="split">
      <div className="split__panel">
        {viaLink && (
          <p className="notice notice--info">
            You're looking at a plan someone shared.{" "}
            <button type="button" className="link-btn" onClick={() => { const own = loadPrefs(); setViaLink(false); setPrefs(own); setEditing(!own.home); }}>Back to my own plan</button>
          </p>
        )}

        <SavedPlaces
          places={prefs.places}
          home={editing ? null : prefs.home}
          onChoose={setHome}
          onChange={(places) => update({ places })}
        />

        {prefs.home && !editing ? (
          <section className="summary" aria-label="Your plan">
            <ActivityIcon k={prefs.activity} />
            <div className="summary__text">
              <p className="summary__where">{prefs.home.label || "A spot on the map"}</p>
              <p className="summary__what">{describePlan(prefs)}</p>
            </div>
            <button type="button" className="btn btn--line btn--sm" onClick={() => setEditing(true)}>Change</button>
          </section>
        ) : (
          <section className="ask" aria-label="Your plan">
            {!prefs.home && (
              <div className="intro">
                <h1>Find the cleanest hour to play.</h1>
                <p>
                  Winter smog in Delhi NCR thickens overnight and thins in the afternoon. Tell us where you're starting from and what you're playing,
                  and we'll find the best time and places nearby.
                </p>
              </div>
            )}
            <div className="field">
              <label className="field__q" htmlFor="home-search">Where are you starting from?</label>
              <PlaceSearch
                inputId="home-search"
                value={prefs.home}
                saved={prefs.places}
                onChange={setHome}
                onPickOnMap={() => setPicking(!picking)}
                picking={picking}
              />
            </div>
            <ActivityPicker value={prefs.activity} onChange={(activity) => update({ activity })} />
            {prefs.activity !== "errands" && <PeopleStepper value={prefs.people} onChange={(n) => update({ people: n })} />}
            <WhenPicker value={prefs.when || []} onChange={(when) => update({ when })} />
            <HealthPicker value={prefs.health} onChange={(health) => update({ health })} />
            {prefs.home && <button type="button" className="btn ask__done" onClick={() => setEditing(false)}>Show my plan</button>}
          </section>
        )}

        {!prefs.home && <NcrNow stations={stations} />}

        {error && (
          <div className="alert" role="alert">
            <p>{error}</p>
            {API_URL && <button className="btn btn--line" onClick={load}>Try again</button>}
          </div>
        )}

        {prefs.home && !plan && loading && <AnswerSkeleton />}

        {plan && prefs.home && (
          <>
            {staleAt && (
              <p className="notice">
                Can't reach the server, so this is the plan from {new Date(staleAt).toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit" })}. The air may have changed.{" "}
                <button className="link-btn" onClick={load}>Try again</button>
              </p>
            )}
            <Answer plan={plan} best={best} loading={loading} prefs={prefs} venue={selVenue} />
            <DaysOutlook days={plan.days} activity={plan.activity} />

            {prefs.activity !== "errands" && prefs.people >= 3 && !editing && (
              <button type="button" className="group-nudge" onClick={onGroup}>
                <span>Coming from different places?</span> Find a spot that's fair for all {prefs.people} of you.
              </button>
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
              hovered={hovered}
              onHover={setHovered}
              showUnnamed={showUnnamed}
              setShowUnnamed={setShowUnnamed}
            />
            <Footer />
          </>
        )}
      </div>

      <MapSheet picking={picking} onCancelPick={() => setPicking(false)}>
        <AirMap
          haze={stations}
          markers={markers}
          links={links}
          fit={fit}
          fitKey={`${prefs.home?.lat},${prefs.home?.lon}|${selected || ""}`}
          focus={prefs.home}
          pickHint={picking ? "Tap where you're starting from" : null}
          onPick={onPick}
          label="Map of air quality and places to play"
          legend={
            <HazeLegend>
              {prefs.home && (
                <>
                  <li><i className="key key--go" />Good air at the venue</li>
                  <li><i className="key key--caution" />Go easy</li>
                  <li><i className="key key--avoid" />Too smoggy</li>
                  <li><i className="key key--indoor" />Indoor</li>
                </>
              )}
            </HazeLegend>
          }
        />
      </MapSheet>
    </div>
  );
}

function readLastPlan() {
  try {
    return JSON.parse(localStorage.getItem(LAST_PLAN));
  } catch {
    return null;
  }
}

function AnswerSkeleton() {
  return (
    <section className="answer skel-answer" aria-busy="true" aria-label="Checking the air near you">
      <span className="skel skel--line" style={{ width: "45%" }} />
      <span className="skel skel--big" />
      <span className="skel skel--line" style={{ width: "70%" }} />
      <span className="skel skel--sky" />
      <span className="sr-only">Checking the air near you…</span>
    </section>
  );
}

function describePlan(p) {
  const a = ACTIVITIES.find((x) => x.key === p.activity)?.label || p.activity;
  const who = p.activity === "errands" ? "" : `, ${p.people} ${p.people === 1 ? "person" : "people"}`;
  const when = p.when?.length ? WHEN.filter((w) => p.when.includes(w.key)).map((w) => w.label.toLowerCase()).join(" or ") : "any time";
  return `${a}${who}, ${when}${p.health === "sensitive" ? ", stricter limits" : ""}`;
}

// The landing snapshot: what the air is doing across NCR right now, from the same stations as the map.
function NcrNow({ stations }) {
  const fresh = stations.filter((s) => s.value != null && !s.stuck && s.age_min != null && s.age_min <= 120);
  if (fresh.length < 5) return null;
  const vals = fresh.map((s) => s.value).sort((a, b) => a - b);
  const median = vals[Math.floor(vals.length / 2)];
  const band = bandFor(median);
  const byValue = [...fresh].sort((a, b) => a.value - b.value);
  const clean = byValue.slice(0, 3);
  const worst = byValue.slice(-3).reverse();
  const short = (n) => n.replace(/,?\s*(Delhi|Noida|Gurugram|Gurgaon|Faridabad|Ghaziabad|Greater Noida)?\s*-\s*[A-Z]+$/, "").trim();
  return (
    <section className="ncr" aria-labelledby="ncr-h">
      <h2 id="ncr-h" className="answer__lead">Across Delhi NCR right now</h2>
      <p className="ncr__big">
        <span className="score score--md">{Math.round(median)}</span>
        <span>µg/m³ PM2.5 at a typical station, <b>{band.label.toLowerCase()}</b></span>
      </p>
      <div className="ncr__cols">
        <div>
          <h3>Cleanest now</h3>
          <ol>{clean.map((s) => <li key={s.id}><span>{short(s.name)}</span><b>{Math.round(s.value)}</b></li>)}</ol>
        </div>
        <div>
          <h3>Worst now</h3>
          <ol>{worst.map((s) => <li key={s.id}><span>{short(s.name)}</span><b>{Math.round(s.value)}</b></li>)}</ol>
        </div>
      </div>
      <p className="field__hint">From {fresh.length} stations that reported in the last 2 hours. Air can differ a lot within a few kilometres, which is why your starting point matters.</p>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <p>
        Air readings come from CPCB stations via OpenAQ and data.gov.in, collected every 15 minutes. Weather and the PM2.5 forecast come from Open-Meteo.
        Places come from OpenStreetMap. Health guidance is general, not medical advice. Your location stays in this browser;
        requests use it rounded to about 100 m.
      </p>
    </footer>
  );
}

function Answer({ plan, best, loading, prefs, venue }) {
  const ref = useRef(null);
  const [pinned, setPinned] = useState(false);
  const [shareState, share] = useShare();

  // Once the big answer scrolls out of view, keep a compact copy pinned at the top.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setPinned(!e.isIntersecting && e.boundingClientRect.top < 0), { rootMargin: "-80px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [best?.start]);

  const a = plan.activity;
  const now = plan.right_now;
  const nowVd = now ? VERDICT[now.verdict] : null;
  const isErrand = a.key === "errands";
  const what = isErrand ? "step out" : a.key === "run" ? "run" : `play ${a.label.toLowerCase().replace(" / turf", "")}`;

  if (!best) {
    const ex = plan.excluded || {};
    const noData = plan.here.value == null;
    return (
      <section className="answer answer--empty">
        <h2 className="answer__lead">{noData ? "No reliable air readings near you right now." : `No ${a.label.toLowerCase()} window fits in the next 24 hours.`}</h2>
        <p className="answer__advice">
          {noData
            ? "No station within 25 km has reported in the last 12 hours. Try again later, or pick another area."
            : ex.daylight && plan.criteria?.dark === "exclude"
            ? `${a.label} needs daylight, and none of your chosen times has ${a.duration_h} hours of it. Sunset is around 5:30 PM in December. Add afternoon.`
            : "None of the times you picked work. Add another part of the day."}
        </p>
      </section>
    );
  }
  const band = bandFor(best.value);
  const shareText = planShareText({ plan, best, band, place: prefs.home.label, venue, sensitive: plan.sensitive });
  const shareUrl = sharedPlanUrl(prefs);
  const onShare = () => share({ title: "Clear Air Window", text: shareText, url: shareUrl });
  const vd = VERDICT[best.verdict] || VERDICT.unknown;
  return (
    <>
    {pinned && (
      <div className="answer-mini" role="status">
        <ActivityIcon k={a.key} />
        <span className="answer-mini__time">{best.now ? "Now" : best.label}<small>{!best.now && best.day.toLowerCase()}</small></span>
        <span className={`tag tag--${vd.cls}`}>{Math.round(best.low)}–{Math.round(best.high)}</span>
        <button type="button" className="btn btn--sm" onClick={onShare}>{shareState === "copied" ? "Copied" : "Share"}</button>
      </div>
    )}
    <section ref={ref} className={`answer ${loading ? "is-loading" : ""}`} aria-live="polite" aria-labelledby="answer-h">
      <h2 id="answer-h" className="answer__lead">{best.verdict === "avoid" ? `Least smoggy time to ${what}` : `Best time to ${what}`}</h2>
      <p className="answer__time">
        <span className="score">{best.now ? "Now" : best.label}</span>
        {!best.now && <span className="answer__day">{best.day.toLowerCase()}</span>}
      </p>
      <p className="answer__air">
        <i className={`swatch fill--${band.key}`} />
        <span><b>{Math.round(best.low)}–{Math.round(best.high)}</b> µg/m³ PM2.5 likely, {band.label.toLowerCase()}</span>
      </p>
      <p className="answer__advice">{best.advice}</p>

      <div className="answer__share">
        <button type="button" className="btn btn--sm" onClick={onShare}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 13V3M6 7l4-4 4 4M4 11v5h12v-5" /></svg>
          {shareState === "copied" ? "Link copied" : "Share this plan"}
        </button>
        <a className="btn btn--sm btn--line" href={whatsappUrl(shareText, shareUrl)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
      </div>

      <SkyBand hourly={plan.hourly} best={best} limits={plan.limits} />

      <ul className="facts">
        {plan.mask && <li className={plan.sensitive ? "facts__health" : ""}>{plan.mask}</li>}
        {nowVd && !best.now && (
          <li>Right now: <span className={`tag tag--${nowVd.cls}`}>{nowVd.label}</span>, up to {Math.round(now.high)} µg/m³.</li>
        )}
        {plan.tip && <li className="facts__warn">{plan.tip}</li>}
        {plan.group?.text && <li>{plan.group.text}</li>}
        {plan.here.contributors?.[0] && (
          <li>
            {CONFIDENCE_LABEL[plan.here.confidence]}: {plan.here.contributors[0].name} station is {fmtKm(plan.here.contributors[0].distance_km)} away and reported {fmtAge(plan.here.contributors[0].age_min)}.
          </li>
        )}
        {plan.best_windows.length > 1 && (
          <li>
            {plan.best_windows[1].verdict === "avoid" ? "Next best: " : "Also good: "}
            {plan.best_windows.slice(1).map((w, i) => <span key={w.start}>{i > 0 && ", "}{w.day.toLowerCase()} {w.label}</span>)}.
          </li>
        )}
      </ul>

      <details className="more">
        <summary>Why this time</summary>
        <WhyThisTime best={best} cleanest={plan.cleanest_window} activity={a} />
        <HowWePick plan={plan} best={best} />
        <p className="more__note">
          {plan.projection_shape === "forecast"
            ? "Later hours follow the CAMS PM2.5 forecast (via Open-Meteo), blended with this area's usual daily cycle."
            : plan.projection_shape === "learned"
            ? "Later hours follow this area's usual daily smog cycle, learned from the last two weeks."
            : "Later hours follow a typical Delhi winter daily cycle (not enough local history yet)."}
          {plan.weather_source === "typical" && " The weather forecast is unavailable, so fog, cold and daylight use a typical December day."}
        </p>
      </details>
    </section>
    </>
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
      <p>
        <b>Score {Math.round(best.score)}</b>, lower is better:{" "}
        {parts.map(([k, v], i) => <span key={k}>{i > 0 && " + "}{PART_LABEL[k]} {Math.round(v)}</span>)}.
        {wx.temp_c != null && <> Around {Math.round(wx.temp_c)}°C{wx.min_visibility_m != null && `, ${fmtVis(wx.min_visibility_m)}`}.</>}
      </p>
      <p>
        You'd breathe in about <b>{best.dose_ug.toLocaleString()} µg</b> of PM2.5 over {activity.duration_h} h of {activity.label.toLowerCase()} at the worst likely level.
      </p>
      {differs && (
        <p>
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
    <div className="how">
      <p>Every possible {plan.activity.duration_h}-hour window gets a score. The lowest wins.</p>
      <ul>
        <li><b>Air</b> is 100 × worst likely PM2.5 ÷ {fine}, the "fine" level for {plan.activity.intensity}-intensity activity{plan.sensitive ? ", tightened by 40% for sensitive people" : ""}. This dominates.</li>
        <li><b>Cold</b> adds 4 per °C below {c.cold_min_c}°C.</li>
        <li><b>Fog</b> adds {Math.round(60 * c.fog_weight)} × the share of hours under 1 km visibility.</li>
        <li><b>After dark</b> is {c.dark === "exclude" ? "not allowed: this needs daylight." : `${c.dark} × the share of the window after sunset.`}</li>
        <li><b>Rain</b> adds 40 × the share of rainy hours.</li>
        <li><b>Rush hour</b> adds {Math.round(15 * c.traffic_weight)} × the share of weekday hours in 8–10 AM or 5–8 PM.</li>
        {c.crowd && <li><b>Busy shops</b> adds 10 × the share of hours in 6–9 PM.</li>}
      </ul>
      <p>
        You breathe about {c.ventilation_m3h} m³ of air an hour doing this.
        {best && ` In the ${best.label} window that's ${best.dose_ug.toLocaleString()} µg of PM2.5.`}
      </p>
    </div>
  );
}
