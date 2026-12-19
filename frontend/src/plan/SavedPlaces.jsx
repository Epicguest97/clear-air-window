import { useState } from "react";
import { MAX_PLACES, PLACE_NAMES, addPlace, removePlace, renamePlace, savedAt } from "../prefs.js";

const PIN = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 18c4-4.6 6-7.6 6-10a6 6 0 1 0-12 0c0 2.4 2 5.4 6 10Z" /><circle cx="10" cy="8" r="2.4" /></svg>;

/** One-tap switching between saved starting points, and saving the current one. */
export default function SavedPlaces({ places = [], home, onChoose, onChange }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const current = savedAt(places, home);
  const unused = PLACE_NAMES.filter((n) => !places.some((p) => p.name.toLowerCase() === n.toLowerCase()));

  function save(n) {
    const clean = (n || "").trim();
    if (!clean || !home) return;
    onChange(addPlace(places, clean, home));
    setSaving(false);
    setName("");
  }

  if (!places.length && !home) return null;

  return (
    <div className="places" aria-label="Your places">
      {places.length > 0 && (
        <div className="places__row">
          {places.map((p) =>
            editing ? (
              <span key={p.id} className="places__edit">
                <input aria-label={`Rename ${p.name}`} defaultValue={p.name} maxLength={20} onBlur={(e) => onChange(renamePlace(places, p.id, e.target.value))} />
                <button type="button" aria-label={`Remove ${p.name}`} onClick={() => onChange(removePlace(places, p.id))}>×</button>
              </span>
            ) : (
              <button key={p.id} type="button" className="places__chip" aria-pressed={current?.id === p.id} onClick={() => onChoose({ lat: p.lat, lon: p.lon, label: p.name })} title={p.label || p.name}>
                {PIN}{p.name}
              </button>
            )
          )}
          <button type="button" className="link-btn places__toggle" onClick={() => setEditing(!editing)}>{editing ? "Done" : "Edit"}</button>
        </div>
      )}

      {home && !current && !editing && (
        saving ? (
          <form className="places__save" onSubmit={(e) => { e.preventDefault(); save(name); }}>
            <span className="places__q">Save "{home.label || "this spot"}" as</span>
            <div className="places__row">
              {unused.map((n) => <button key={n} type="button" className="places__chip places__chip--add" onClick={() => save(n)}>{n}</button>)}
              <input className="places__name" placeholder="Other name" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} aria-label="Name for this place" />
              <button type="submit" className="btn btn--sm" disabled={!name.trim()}>Save</button>
              <button type="button" className="link-btn" onClick={() => setSaving(false)}>Cancel</button>
            </div>
            {places.length >= MAX_PLACES && <small className="field__hint">You have {MAX_PLACES} places. Saving another replaces the oldest.</small>}
          </form>
        ) : (
          <button type="button" className="link-btn places__add" onClick={() => setSaving(true)}>+ Save this place for one-tap switching</button>
        )
      )}
    </div>
  );
}
