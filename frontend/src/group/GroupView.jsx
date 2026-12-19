import { useEffect, useMemo, useRef, useState } from "react";
import { getPlan, getVenues } from "../api.js";
import { bandFor, fmtKm } from "../format.js";
import PlaceSearch from "../PlaceSearch.jsx";
import AirMap, { HazeLegend, esc } from "../map/AirMap.jsx";
import useStations from "../map/useStations.js";
import { ActivityPicker, HealthPicker, WhenPicker } from "../plan/Controls.jsx";
import MapSheet from "../components/MapSheet.jsx";
import { loadPrefs } from "../prefs.js";
import { useShare, whatsappUrl } from "../share.js";
import SkyBand from "../plan/SkyBand.jsx";
import { VERDICT, directionsUrl, searchBookingUrl } from "../plan/links.js";
import { Footer } from "../plan/PlanView.jsx";
import { decodeGroup, encodeGroup, middlePoint, rankVenues } from "./meet.js";

const KEY = "caw.group";
const MAX_PEOPLE = 12;
let seq = 0;
const newPerson = (name) => ({ id: `p${Date.now()}-${seq++}`, name, lat: null, lon: null, label: "" });

function initialGroup() {
  const m = window.location.hash.match(/^#g=([A-Za-z0-9+/]+)/);
  if (m) {
    const g = decodeGroup(m[1]);
    if (g?.people.length) return g;
  }
  try {
    const g = JSON.parse(localStorage.getItem(KEY));
    if (g?.people) return g;
  } catch { /* fall through */ }
  return { activity: "football", when: [], health: "general", people: [newPerson("You"), newPerson("Friend 2"), newPerson("Friend 3"), newPerson("Friend 4")] };
}

const initials = (name) => (name || "?").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";

export default function GroupView() {
  const [group, setGroup] = useState(initialGroup);
  const [mode, setMode] = useState("fair");
  const [picking, setPicking] = useState(null); // "add" | person id
  const [venues, setVenues] = useState(null);
  const [venuesError, setVenuesError] = useState(null);
  const [chosenId, setChosenId] = useState(null);
  const [plan, setPlan] = useState(null);
  const [planError, setPlanError] = useState(null);
  const [shareState, shareIt] = useShare();
  const [saved] = useState(() => loadPrefs().places || []);
  const stations = useStations();
  const listEnd = useRef(null);

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(group)); }, [group]);
  useEffect(() => {
    if (window.location.hash.startsWith("#g=")) history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  const set = (patch) => setGroup((g) => ({ ...g, ...patch }));
  const setPerson = (id, patch) => setGroup((g) => ({ ...g, people: g.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const removePerson = (id) => setGroup((g) => ({ ...g, people: g.people.filter((p) => p.id !== id) }));
  const addPerson = (patch = {}) =>
    setGroup((g) => (g.people.length >= MAX_PEOPLE ? g : { ...g, people: [...g.people, { ...newPerson(`Friend ${g.people.length + 1}`), ...patch }] }));

  const located = group.people.filter((p) => p.lat != null);
  const mid = useMemo(() => (located.length >= 2 ? middlePoint(located) : null), [located.map((p) => `${p.lat},${p.lon}`).join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const midKey = mid ? `${mid.lat.toFixed(3)},${mid.lon.toFixed(3)}` : "";

  useEffect(() => {
    if (!mid) { setVenues(null); return; }
    let alive = true;
    setVenues(null);
    setVenuesError(null);
    const t = setTimeout(async () => {
      try {
        const v = await getVenues({ ...mid, activity: group.activity, sensitive: group.health === "sensitive" });
        if (alive) setVenues(v);
      } catch (e) {
        if (alive) setVenuesError(e.message);
      }
    }, 350);
    return () => { alive = false; clearTimeout(t); };
  }, [midKey, group.activity, group.health]); // eslint-disable-line react-hooks/exhaustive-deps

  const ranked = useMemo(() => {
    const vs = (venues?.venues || []).filter((v) => v.named || v.source === "community");
    return located.length >= 2 ? rankVenues(vs, located, mode) : [];
  }, [venues, mode, located.map((p) => `${p.id}${p.name}${p.lat},${p.lon}`).join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const chosen = ranked.find((r) => r.venue.id === chosenId) || ranked[0];

  useEffect(() => { setChosenId(null); }, [mode, midKey]);

  useEffect(() => {
    if (!chosen) { setPlan(null); return; }
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const p = await getPlan({ lat: chosen.venue.lat, lon: chosen.venue.lon, activity: group.activity, people: Math.max(1, group.people.length), when: group.when, sensitive: group.health === "sensitive" });
        if (alive) { setPlan(p); setPlanError(null); }
      } catch (e) {
        if (alive) setPlanError(e.message);
      }
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [chosen?.venue.id, group.activity, group.people.length, group.when.join(","), group.health]); // eslint-disable-line react-hooks/exhaustive-deps

  function onPick(pt) {
    if (picking === "add") {
      const empty = group.people.find((p) => p.lat == null);
      if (empty) return setPerson(empty.id, { ...pt, label: "A spot on the map" });
      addPerson({ ...pt, label: "A spot on the map" });
      if (group.people.length + 1 >= MAX_PEOPLE) setPicking(null);
      return;
    }
    setPerson(picking, { ...pt, label: "A spot on the map" });
    setPicking(null);
  }

  const groupUrl = () => `${window.location.origin}${window.location.pathname}?view=group#g=${encodeGroup(group)}`;
  const groupText = () => {
    if (!chosen) return "Where should we meet?";
    const when = best ? ` ${best.now ? "now" : `${best.day.toLowerCase()} ${best.label}`}, PM2.5 likely ${Math.round(best.low)}–${Math.round(best.high)}` : "";
    return `Let's meet at ${chosen.venue.name}: the longest trip is ${fmtKm(chosen.longest)}.${when ? ` Best time:${when}.` : ""}`;
  };
  const share = () => shareIt({ title: "Clear Air Window", text: groupText(), url: groupUrl() });

  const markers = useMemo(() => {
    const out = [];
    for (const r of ranked.slice(0, 12)) {
      const v = r.venue;
      const isSel = chosen && v.id === chosen.venue.id;
      const vd = v.air?.indoor === true ? "indoor" : v.air?.verdict || "unknown";
      out.push({
        key: `v-${v.id}`, lat: v.lat, lon: v.lon, z: isSel ? 40 : 10, title: v.name, onClick: () => setChosenId(v.id),
        html: `<span class="pin-v pin-v--${vd} ${isSel ? "is-sel" : ""}"><i></i><b>${esc(v.name)}</b></span>`,
      });
    }
    if (mid) out.push({ key: "mid", lat: mid.lat, lon: mid.lon, z: 20, title: "The middle point for your group", html: `<span class="pin-mid"></span>` });
    for (const p of located) {
      out.push({ key: `p-${p.id}`, lat: p.lat, lon: p.lon, z: 50, title: p.name, html: `<span class="pin-person">${esc(initials(p.name))}<b>${esc(p.name)}</b></span>` });
    }
    return out;
  }, [ranked, chosen?.venue.id, mid, located.map((p) => `${p.id}${p.name}${p.lat}`).join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const links = chosen ? chosen.legs.map((l) => ({ from: [l.person.lat, l.person.lon], to: [chosen.venue.lat, chosen.venue.lon], width: 2, opacity: 0.75 })) : [];
  const fit = located.length ? [...located.map((p) => [p.lat, p.lon]), ...(chosen ? [[chosen.venue.lat, chosen.venue.lon]] : [])] : null;
  // Hold the view still while someone is tapping in people; frame everyone when they finish.
  const fitKey = picking ? "hold" : `${located.map((p) => `${p.lat},${p.lon}`).join("|")}#${chosen?.venue.id || ""}`;

  const pickHint = picking === "add" ? "Tap the map to add each person. Tap Done when finished." : picking ? `Tap where ${group.people.find((p) => p.id === picking)?.name || "they"} is coming from` : null;
  const maxLeg = chosen ? Math.max(...chosen.legs.map((l) => l.km), 0.1) : 1;
  const best = plan?.best_windows?.[0];

  return (
    <div className="split">
      <div className="split__panel">
        <section className="ask" aria-label="Your group">
          <div className="intro">
            <h1>Find a fair place to meet.</h1>
            <p>Add where everyone is coming from. We'll find places to play that keep everyone's trip short, and the cleanest time to go.</p>
          </div>
          <ActivityPicker value={group.activity} onChange={(activity) => set({ activity })} />
          <WhenPicker value={group.when} onChange={(when) => set({ when })} />
          <HealthPicker value={group.health} onChange={(health) => set({ health })} />

          <fieldset className="field">
            <legend className="field__q">Who's coming, and from where?</legend>
            <ol className="people">
              {group.people.map((p, i) => (
                <li key={p.id} className={`person ${p.lat != null ? "is-set" : ""}`}>
                  <span className="person__badge" aria-hidden="true">{initials(p.name)}</span>
                  <input className="person__name" value={p.name} maxLength={24} aria-label={`Name of person ${i + 1}`} onChange={(e) => setPerson(p.id, { name: e.target.value })} />
                  <div className="person__where">
                    <PlaceSearch
                      size="sm"
                      placeholder="Where from?"
                      value={p.lat != null ? p : null}
                      allowMyLocation={i === 0}
                      saved={i === 0 ? saved : []}
                      onChange={(pt) => setPerson(p.id, pt)}
                      onPickOnMap={() => setPicking(picking === p.id ? null : p.id)}
                      picking={picking === p.id}
                    />
                  </div>
                  <button type="button" className="person__x" aria-label={`Remove ${p.name}`} onClick={() => removePerson(p.id)} disabled={group.people.length <= 2}>×</button>
                </li>
              ))}
            </ol>
            <div className="people__add" ref={listEnd}>
              <button type="button" className="btn btn--line" onClick={() => addPerson()} disabled={group.people.length >= MAX_PEOPLE}>Add a person</button>
              <button type="button" className={`btn ${picking === "add" ? "" : "btn--line"}`} aria-pressed={picking === "add"} onClick={() => setPicking(picking === "add" ? null : "add")} disabled={group.people.length >= MAX_PEOPLE && picking !== "add"}>
                {picking === "add" ? "Done adding" : "Add by tapping the map"}
              </button>
            </div>
            <p className="field__hint">
              {located.length < 2
                ? "Set a starting point for at least two people. Works best for 4 to 10."
                : `${located.length} of ${group.people.length} placed.${located.length < group.people.length ? " People without a starting point are left out of the distances." : ""}`}
            </p>
          </fieldset>
        </section>

        {located.length >= 2 && (
          <section className="meet" aria-labelledby="meet-h">
            <div className="meet__head">
              <h2 id="meet-h" className="answer__lead">Meet at</h2>
              <div className="seg seg--sm" role="radiogroup" aria-label="Rank places by">
                <button type="button" role="radio" aria-checked={mode === "fair"} className="seg__opt" onClick={() => setMode("fair")}>Fairest trip</button>
                <button type="button" role="radio" aria-checked={mode === "total"} className="seg__opt" onClick={() => setMode("total")}>Least total travel</button>
              </div>
            </div>

            {!venues && !venuesError && <p className="loading">Looking for places near the middle of your group…</p>}
            {venuesError && <div className="alert" role="alert"><p>{venuesError}</p></div>}
            {venues && !ranked.length && (
              <p className="empty">No places for this activity within 8 km of the middle of your group. OpenStreetMap is thin here; try another activity, or try moving the group's starting points.</p>
            )}

            {chosen && (
              <>
                <p className="meet__name">{chosen.venue.name}</p>
                <p className="meet__sum">
                  {mode === "fair"
                    ? <>The longest trip is <b>{fmtKm(chosen.longest)}</b>. Everyone together travels {fmtKm(chosen.total)}.</>
                    : <>Everyone together travels <b>{fmtKm(chosen.total)}</b>. The longest trip is {fmtKm(chosen.longest)}.</>}
                  {" "}Straight-line distance; roads add about a third.
                </p>
                <VenueAir v={chosen.venue} />

                <ul className="legs" aria-label="Distance for each person">
                  {[...chosen.legs].sort((a, b) => b.km - a.km).map((l) => (
                    <li key={l.person.id}>
                      <span className="legs__who"><i className="person__badge person__badge--sm">{initials(l.person.name)}</i>{l.person.name}</span>
                      <span className="legs__bar"><i style={{ width: `${(l.km / maxLeg) * 100}%` }} /></span>
                      <span className="legs__km">{fmtKm(l.km)}</span>
                    </li>
                  ))}
                </ul>

                <div className="meet__time">
                  {planError && <p className="alert">{planError}</p>}
                  {best && plan && (
                    <>
                      <p className="meet__when">
                        Best time there: <b className="score score--md">{best.now ? "Now" : best.label}</b> {!best.now && best.day.toLowerCase()}
                      </p>
                      <p className="answer__air">
                        <i className={`swatch fill--${bandFor(best.value).key}`} />
                        <span><b>{Math.round(best.low)}–{Math.round(best.high)}</b> µg/m³ PM2.5 likely. {best.advice}</span>
                      </p>
                      <SkyBand hourly={plan.hourly} best={best} compact />
                      {plan.group?.text && <p className="field__hint">{plan.group.text}</p>}
                    </>
                  )}
                </div>

                <div className="meet__actions">
                  <a className="btn" href={directionsUrl(chosen.venue)} target="_blank" rel="noopener noreferrer">Directions</a>
                  {chosen.venue.booking_url
                    ? <a className="btn btn--line" href={chosen.venue.booking_url} target="_blank" rel="noopener noreferrer">Book</a>
                    : <a className="btn btn--line" href={searchBookingUrl(chosen.venue, plan?.location?.region_name)} target="_blank" rel="noopener noreferrer">Find booking</a>}
                  <button type="button" className="btn btn--line" onClick={share}>{shareState === "copied" ? "Link copied" : "Share with the group"}</button>
                  <a className="btn btn--line" href={whatsappUrl(groupText(), groupUrl())} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                </div>

                {ranked.length > 1 && (
                  <div className="others">
                    <h3 className="others__h">Other places</h3>
                    <ol className="others__list">
                      {ranked.slice(0, 8).map((r) => {
                        const on = r.venue.id === chosen.venue.id;
                        const vd = VERDICT[r.venue.air?.indoor === true ? "go" : r.venue.air?.verdict || "unknown"];
                        return (
                          <li key={r.venue.id}>
                            <button type="button" className={`others__opt ${on ? "is-on" : ""}`} aria-pressed={on} onClick={() => setChosenId(r.venue.id)}>
                              <span className="others__name">{r.venue.name}</span>
                              <span className="others__km">{mode === "fair" ? `longest ${fmtKm(r.longest)}` : `total ${fmtKm(r.total)}`}</span>
                              <span className={`tag tag--${vd.cls}`}>{r.venue.air?.indoor === true ? "Indoor" : vd.label}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}
              </>
            )}
          </section>
        )}
        <Footer />
      </div>

      <MapSheet picking={!!picking} onCancelPick={() => setPicking(null)}>
        <AirMap
          haze={stations}
          markers={markers}
          links={links}
          fit={fit}
          fitKey={fitKey}
          pickHint={pickHint}
          onPick={onPick}
          label="Map of your group, the middle point and places to meet"
          legend={
            <HazeLegend>
              <li><i className="key key--person" />Someone in your group</li>
              {mid && <li><i className="key key--mid" />Middle point</li>}
              {ranked.length > 0 && <li><i className="key key--go" />Place to meet, coloured by air</li>}
            </HazeLegend>
          }
        />
      </MapSheet>
    </div>
  );
}

function VenueAir({ v }) {
  const air = v.air || {};
  const vd = VERDICT[air.indoor === true ? "go" : air.verdict || "unknown"];
  const bits = [
    air.indoor === true ? "Indoor, shielded from most of the smog" : air.indoor === false ? "Outdoor" : v.maybe_indoor ? "May have indoor halls" : null,
    v.private ? "may be members only" : null,
    v.price_note || null,
  ].filter(Boolean);
  return (
    <p className="meet__air">
      <span className={`tag tag--${vd.cls}`}>{air.indoor === true ? "Indoor" : vd.label}{air.indoor !== true && air.high != null ? `, up to ${Math.round(air.high)} now` : ""}</span>
      {bits.length > 0 && <span>{bits.join(", ")}</span>}
    </p>
  );
}
