import { useState } from "react";
import { ACTIVITIES } from "../prefs.js";
import { postVenue } from "../api.js";

export default function AddVenue({ activity, point, onNeedPoint, onDone, onCancel }) {
  const [form, setForm] = useState({ name: "", activities: [activity], indoor: false, booking_url: "", phone: "", price_note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (k) => set("activities", form.activities.includes(k) ? form.activities.filter((x) => x !== k) : [...form.activities, k]);

  async function submit(e) {
    e.preventDefault();
    if (!point) return setError("Click the map where the venue is.");
    setBusy(true);
    setError(null);
    try {
      const v = await postVenue({ ...form, lat: point.lat, lon: point.lon, booking_url: form.booking_url.trim() || null });
      onDone(v);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="sheet" onSubmit={submit} aria-labelledby="addv-h">
      <h3 id="addv-h">Add a place</h3>
      <p className="sheet__hint">{point ? "Location set from the map. Click again to move it." : "Click the map where it is."}{" "}
        {!point && <button type="button" className="link-btn" onClick={onNeedPoint}>Pick on map</button>}
      </p>
      <label>Name<input value={form.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} placeholder="e.g. Goal Box Turf, Pari Chowk" /></label>
      <fieldset>
        <legend>Good for</legend>
        <div className="chips">
          {ACTIVITIES.map((a) => (
            <label key={a.key} className="check"><input type="checkbox" checked={form.activities.includes(a.key)} onChange={() => toggle(a.key)} />{a.label}</label>
          ))}
        </div>
      </fieldset>
      <label className="check"><input type="checkbox" checked={form.indoor} onChange={(e) => set("indoor", e.target.checked)} />Indoor or covered</label>
      <label>Booking link <span className="opt">optional</span><input type="url" value={form.booking_url} onChange={(e) => set("booking_url", e.target.value)} placeholder="https://…" /></label>
      <div className="sheet__two">
        <label>Phone <span className="opt">optional</span><input value={form.phone} onChange={(e) => set("phone", e.target.value)} maxLength={20} inputMode="tel" /></label>
        <label>Price <span className="opt">optional</span><input value={form.price_note} onChange={(e) => set("price_note", e.target.value)} maxLength={60} placeholder="₹1200/hr" /></label>
      </div>
      <p className="sheet__hint">Only add a business's public contact details, not personal numbers.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="sheet__actions">
        <button className="btn" disabled={busy || !form.name.trim() || !form.activities.length}>{busy ? "Adding…" : "Add place"}</button>
        <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
