import { useEffect, useState } from "react";
import { cancelGame, joinGame, leaveGame, postGame } from "../api.js";
import { fmtKm } from "../format.js";
import { VERDICT, directionsUrl } from "./links.js";

function fmtWhen(iso) {
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86400000);
  const day = d.toDateString() === today.toDateString() ? "Today" : d.toDateString() === tomorrow.toDateString() ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  return `${day}, ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

function toLocalInput(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function Games({ games, activity, hostDraft, setHostDraft, defaultStart, defaultNeeded, onChanged, onNeedPoint, point }) {
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);

  async function act(g) {
    setBusyId(g.id);
    setError(null);
    try {
      await (g.mine ? cancelGame(g.id) : g.you_joined ? leaveGame(g.id) : joinGame(g.id));
      await onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="panel games" aria-labelledby="games-h">
      <header className="panel__head panel__head--row">
        <div>
          <h2 id="games-h">{activity.key === "run" ? "Group runs nearby" : `Open ${activity.label.toLowerCase()} games nearby`}</h2>
          <p className="panel__sub">Players looking for more. Tap "I'm in" to take a spot. The air shown is the outlook for that place and time.</p>
        </div>
        {!hostDraft && (
          <button className="btn btn--sm" onClick={() => setHostDraft({ venue_name: "", lat: point?.lat, lon: point?.lon })}>Post a game</button>
        )}
      </header>

      {hostDraft && (
        <HostForm
          activity={activity}
          draft={hostDraft}
          defaultStart={defaultStart}
          defaultNeeded={defaultNeeded}
          onNeedPoint={onNeedPoint}
          onCancel={() => setHostDraft(null)}
          onDone={async () => { setHostDraft(null); await onChanged(); }}
        />
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {games.length === 0 && !hostDraft && (
        <p className="empty">No open games within 15 km yet. Post one and others nearby will see it.</p>
      )}
      <ul className="game-list">
        {games.map((g) => {
          const vd = g.air ? VERDICT[g.air.verdict] : null;
          const full = g.spots_left === 0 && !g.you_joined;
          return (
            <li key={g.id} className="game">
              <div className="game__when">{fmtWhen(g.start)}<small>{g.duration_h} h</small></div>
              <div className="game__body">
                <p className="game__title">{g.venue_name}</p>
                <p className="game__meta">
                  Hosted by {g.host_name}, {fmtKm(g.distance_km)} from you
                  {vd && <span className={`verdict-chip verdict-chip--${vd.cls}`}>{vd.label}<small> up to {Math.round(g.air.high)}</small></span>}
                </p>
                {g.note && <p className="game__note">{g.note}</p>}
                <p className="game__links">
                  <a className="pill-link" href={directionsUrl(g)} target="_blank" rel="noopener noreferrer">Directions</a>
                  {g.booking_url && <a className="pill-link" href={g.booking_url} target="_blank" rel="noopener noreferrer">Venue booking</a>}
                </p>
              </div>
              <div className="game__spots">
                <b>{g.spots_left}</b><span>of {g.players_needed} spots left</span>
                {g.mine ? (
                  <>
                    <span className="game__mine">Your game</span>
                    <button className="link-btn" disabled={busyId === g.id} onClick={() => act(g)}>Cancel game</button>
                  </>
                ) : (
                  <button className={`btn btn--sm ${g.you_joined ? "btn--quiet" : ""}`} disabled={busyId === g.id || full} onClick={() => act(g)}>
                    {full ? "Full" : g.you_joined ? "Leave" : "I'm in"}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function HostForm({ activity, draft, defaultStart, defaultNeeded, onNeedPoint, onCancel, onDone }) {
  const [form, setForm] = useState({
    venue_name: draft.venue_name || "",
    start: defaultStart ? toLocalInput(defaultStart) : "",
    players_needed: defaultNeeded || 2,
    host_name: localStorage.getItem("caw.name") || "",
    note: "",
    booking_url: draft.booking_url || "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (draft.venue_name) set("venue_name", draft.venue_name);
    if (draft.booking_url) set("booking_url", draft.booking_url);
  }, [draft.venue_name, draft.booking_url]);

  async function submit(e) {
    e.preventDefault();
    if (draft.lat == null) return setError("Pick the venue on the map, or use 'Post a game here' on a venue.");
    setBusy(true);
    setError(null);
    try {
      localStorage.setItem("caw.name", form.host_name.trim());
      await postGame({
        activity: activity.key,
        venue_name: form.venue_name,
        venue_id: draft.venue_id,
        lat: draft.lat,
        lon: draft.lon,
        start: new Date(form.start).toISOString(),
        duration_h: activity.duration_h,
        players_needed: +form.players_needed,
        host_name: form.host_name,
        note: form.note,
        booking_url: form.booking_url.trim() || null,
      });
      await onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="sheet" onSubmit={submit} aria-labelledby="host-h">
      <h3 id="host-h">Post a {activity.label.toLowerCase()} game</h3>
      <label>Where<input value={form.venue_name} onChange={(e) => set("venue_name", e.target.value)} required maxLength={80} placeholder="Venue name" /></label>
      <p className="sheet__hint">
        {draft.lat != null ? "Location set." : "No location yet."}{" "}
        <button type="button" className="link-btn" onClick={onNeedPoint}>{draft.lat != null ? "Move on map" : "Pick on map"}</button>
      </p>
      <div className="sheet__two">
        <label>When<input type="datetime-local" value={form.start} onChange={(e) => set("start", e.target.value)} required /></label>
        <label>Players needed<input type="number" min="1" max="30" value={form.players_needed} onChange={(e) => set("players_needed", e.target.value)} required /></label>
      </div>
      <label>Your first name<input value={form.host_name} onChange={(e) => set("host_name", e.target.value)} required maxLength={30} autoComplete="given-name" /></label>
      <label>Note <span className="opt">optional</span><input value={form.note} onChange={(e) => set("note", e.target.value)} maxLength={160} placeholder="Level, split of turf cost, what to bring" /></label>
      <label>Booking link <span className="opt">optional</span><input type="url" value={form.booking_url} onChange={(e) => set("booking_url", e.target.value)} placeholder="https://…" /></label>
      <p className="sheet__hint">Anyone nearby can see this. Don't post phone numbers; meet at the venue.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="sheet__actions">
        <button className="btn" disabled={busy}>{busy ? "Posting…" : "Post game"}</button>
        <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
