import { useState } from "react";

export default function AddGround({ active, pending, onStart, onCancel, onSave }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (!active) {
    return <button className="btn btn--quiet" onClick={onStart}>Add a ground</button>;
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave({ name: name.trim(), lat: pending.lat, lon: pending.lon });
      setName("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="add-ground" onSubmit={submit}>
      {!pending ? (
        <p>Click the map where the ground is.</p>
      ) : (
        <>
          <label htmlFor="gname">Ground name</label>
          <input id="gname" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hostel 4 nets" required maxLength={60} autoFocus />
          <button className="btn" disabled={busy || !name.trim()}>{busy ? "Saving…" : "Save ground"}</button>
        </>
      )}
      <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
