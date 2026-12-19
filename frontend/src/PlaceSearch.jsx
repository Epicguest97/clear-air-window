import { useEffect, useId, useRef, useState } from "react";
import { PLACES } from "./prefs.js";

// Photon (OpenStreetMap geocoder), limited to Delhi NCR.
const BBOX = "76.8,28.2,77.75,28.95";

async function search(q, signal) {
  const url = `https://photon.komoot.io/api/?${new URLSearchParams({ q, limit: "6", lang: "en", bbox: BBOX })}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error("search failed");
  const data = await res.json();
  const seen = new Set();
  return (data.features || [])
    .map((f) => {
      const p = f.properties || {};
      const name = p.name || [p.housenumber, p.street].filter(Boolean).join(" ");
      const context = [...new Set([p.district || p.locality, p.city || p.county].filter((x) => x && x !== name))].filter((x, i, a) => !a.some((y, j) => j !== i && y.includes(x) && y !== x)).join(", ");
      return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], label: name, context };
    })
    .filter((r) => {
      const k = `${r.label}|${r.context}`;
      if (!r.label || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/**
 * Type a place, use your current location, or pick a popular area.
 * onChange({lat, lon, label})
 */
export default function PlaceSearch({ value, onChange, saved = [], placeholder = "Search a place, sector or campus", allowMyLocation = true, autoFocus, inputId, onPickOnMap, picking, size = "lg" }) {
  const id = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  const [error, setError] = useState(null);
  const box = useRef(null);
  const input = useRef(null);

  useEffect(() => {
    if (q.trim().length < 3) { setResults([]); return; }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        setResults(await search(q.trim(), ctl.signal));
        setError(null);
      } catch (e) {
        if (e.name !== "AbortError") setError("Search isn't reachable. Pick an area below or tap the map.");
      } finally {
        setBusy(false);
      }
    }, 280);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);

  useEffect(() => {
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  const typing = q.trim().length >= 3;
  const options = typing
    ? results.map((r) => ({ ...r, kind: "result" }))
    : [
        ...(allowMyLocation ? [{ kind: "me", label: "Use my current location" }] : []),
        ...saved.map((p) => ({ lat: p.lat, lon: p.lon, label: p.name, context: p.label && p.label !== p.name ? p.label : "", kind: "saved" })),
        ...PLACES.map((p) => ({ lat: p.lat, lon: p.lon, label: p.name, kind: "preset" })),
      ];

  function choose(o) {
    setOpen(false);
    setQ("");
    if (o.kind === "me") return locate();
    onChange({ lat: o.lat, lon: o.lon, label: o.label });
  }

  function locate() {
    if (!navigator.geolocation) return setError("This browser can't share location. Search instead, or tap the map.");
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setBusy(false); setError(null); onChange({ lat: pos.coords.latitude, lon: pos.coords.longitude, label: "My location" }); },
      () => { setBusy(false); setError("Location access was blocked. Search instead, or tap the map."); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
    );
  }

  function onKey(e) {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(options.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter" && open && options[active]) { e.preventDefault(); choose(options[active]); }
    else if (e.key === "Escape") { setOpen(false); }
  }

  return (
    <div className={`place place--${size}`} ref={box}>
      <div className={`place__field ${value ? "has-value" : ""}`}>
        <svg className="place__icon" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M10 18c4-4.6 6-7.6 6-10a6 6 0 1 0-12 0c0 2.4 2 5.4 6 10Z" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
        <input
          ref={input}
          id={inputId}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
          aria-autocomplete="list"
          aria-label={inputId ? undefined : placeholder}
          autoFocus={autoFocus}
          value={q}
          placeholder={value?.label || placeholder}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
        />
        {busy && <span className="place__busy" aria-label="Searching" />}
        {onPickOnMap && (
          <button type="button" className={`place__map ${picking ? "is-on" : ""}`} aria-pressed={!!picking} onClick={onPickOnMap} title="Tap the map instead">
            {picking ? "Tap the map" : "Map"}
          </button>
        )}
      </div>
      {open && (typing ? results.length > 0 || !busy : true) && (
        <ul className="place__list" id={`${id}-list`} role="listbox">
          {options.map((o, i) => [
            o.kind === "saved" && options[i - 1]?.kind !== "saved" && <li key="saved" className="place__group" role="presentation">Your places</li>,
            o.kind === "preset" && options[i - 1]?.kind !== "preset" && <li key="group" className="place__group" role="presentation">Popular areas</li>,
            <li
              key={`${o.kind}-${o.label}-${i}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`place__opt place__opt--${o.kind} ${i === active ? "is-active" : ""}`}
              onPointerDown={(e) => { e.preventDefault(); choose(o); }}
              onMouseEnter={() => setActive(i)}
            >
              <span>{o.label}</span>
              {o.context && <small>{o.context}</small>}
            </li>,
          ])}
          {typing && !busy && results.length === 0 && <li className="place__empty" role="presentation">Nothing found in Delhi NCR. Try a sector, market or campus name.</li>}
        </ul>
      )}
      {error && <p className="place__error" role="alert">{error}</p>}
    </div>
  );
}
