import { useState } from "react";
import { ACTIVITIES, PLACES, WHEN } from "../prefs.js";

export default function Setup({ prefs, onChange, pickMode, setPickMode }) {
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState(null);

  function useMyLocation() {
    if (!navigator.geolocation) {
      setLocError("Your browser can't share location. Pick an area or click the map.");
      return;
    }
    setLocating(true);
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onChange({ home: { lat: pos.coords.latitude, lon: pos.coords.longitude, label: "Your location" } });
      },
      () => {
        setLocating(false);
        setLocError("Location permission was blocked. Pick an area or click the map instead.");
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
    );
  }

  return (
    <section className="setup" aria-label="Your plan">
      <div className="setup__group">
        <span className="setup__label" id="where-l">Where from</span>
        <div className="setup__row" role="group" aria-labelledby="where-l">
          <button className="btn btn--quiet btn--sm" onClick={useMyLocation} disabled={locating}>
            {locating ? "Finding you…" : "Use my location"}
          </button>
          <select
            className="select"
            aria-label="Pick an area"
            value=""
            onChange={(e) => {
              const p = PLACES[+e.target.value];
              if (p) onChange({ home: { lat: p.lat, lon: p.lon, label: p.name } });
            }}
          >
            <option value="">Pick an area…</option>
            {PLACES.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
          </select>
          <button className="link-btn" aria-pressed={pickMode === "home"} onClick={() => setPickMode(pickMode === "home" ? null : "home")}>
            {pickMode === "home" ? "Click the map…" : "Pick on map"}
          </button>
        </div>
        {prefs.home && <p className="setup__hint">From: {prefs.home.label || "a spot on the map"}. Saved only in this browser.</p>}
        {locError && <p className="error" role="alert">{locError}</p>}
      </div>

      <div className="setup__group">
        <span className="setup__label" id="what-l">What</span>
        <div className="chips" role="radiogroup" aria-labelledby="what-l">
          {ACTIVITIES.map((a) => (
            <button key={a.key} role="radio" aria-checked={prefs.activity === a.key} className="chip-lg" onClick={() => onChange({ activity: a.key })}>
              {a.label}
            </button>
          ))}
        </div>
      </div>

      <div className="setup__group">
        <span className="setup__label" id="when-l">When can you go</span>
        <div className="chips" role="group" aria-labelledby="when-l">
          <button className="chip-lg" aria-pressed={!prefs.when?.length} onClick={() => onChange({ when: [] })}>Any time</button>
          {WHEN.map((w) => {
            const on = prefs.when?.includes(w.key);
            return (
              <button key={w.key} className="chip-lg" aria-pressed={!!on}
                onClick={() => onChange({ when: on ? prefs.when.filter((x) => x !== w.key) : [...(prefs.when || []), w.key] })}>
                {w.label}
              </button>
            );
          })}
        </div>
      </div>

      {prefs.activity !== "errands" && (
        <div className="setup__group setup__group--people">
          <label className="setup__label" htmlFor="people">How many people</label>
          <div className="stepper">
            <button aria-label="One fewer person" onClick={() => onChange({ people: Math.max(1, prefs.people - 1) })}>−</button>
            <input id="people" type="number" min="1" max="60" value={prefs.people} onChange={(e) => onChange({ people: Math.min(60, Math.max(1, +e.target.value || 1)) })} />
            <button aria-label="One more person" onClick={() => onChange({ people: Math.min(60, prefs.people + 1) })}>+</button>
          </div>
        </div>
      )}
    </section>
  );
}
