import { useState } from "react";
import { fmtKm } from "../format.js";
import { VERDICT, directionsUrl, searchBookingUrl } from "./links.js";

const FILTERS = [
  { id: "all", label: "All", test: () => true },
  { id: "indoor", label: "Indoor", test: (v) => v.air?.indoor === true || v.maybe_indoor },
  { id: "book", label: "Can book or call", test: (v) => v.bookable },
];
const PAGE = 6;

export default function VenueList({ loading, error, onRetry, incomplete, venues, activity, areaName, selected, onSelect, hovered, onHover, onHostHere, showUnnamed, setShowUnnamed, onAddVenue }) {
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  const named = showUnnamed ? venues : venues.filter((v) => v.named || v.source === "community");
  const hidden = venues.length - named.length;
  const isShop = activity.key === "errands";
  const f = FILTERS.find((x) => x.id === filter);
  const shown = named.filter(f.test);
  const visible = shown.slice(0, limit);

  return (
    <section className="panel venues" aria-labelledby="venues-h">
      <header className="panel__head panel__head--row">
        <div>
          <h2 id="venues-h">{isShop ? "Shops near you" : "Places to play"}</h2>
          <p className="panel__sub">
            {isShop
              ? "From OpenStreetMap. Check opening hours before you go."
              : "Cleanest air first, then places you can book, then the nearest. Indoor halls keep out most of the smog."}
          </p>
        </div>
        <button className="btn btn--line btn--sm" onClick={onAddVenue}>{isShop ? "Add a shop" : "Add a place"}</button>
      </header>

      {!isShop && named.length > 0 && (
        <div className="seg seg--sm venues__filter" role="radiogroup" aria-label="Show">
          {FILTERS.map((x) => {
            const n = named.filter(x.test).length;
            return (
              <button key={x.id} type="button" role="radio" aria-checked={filter === x.id} className="seg__opt" onClick={() => { setFilter(x.id); setLimit(PAGE); }}>
                {x.label} <span className="seg__n">{n}</span>
              </button>
            );
          })}
        </div>
      )}

      {loading && <p className="loading">Finding places near you. The first search in a new area takes a few seconds…</p>}
      {error && <p className="notice">Couldn't load places: {error} <button className="link-btn" onClick={onRetry}>Try again</button></p>}
      {incomplete && <p className="notice">Couldn't reach OpenStreetMap just now, so this list may be missing places. Try again in a minute.</p>}
      {!loading && !error && shown.length === 0 && (
        <div className="empty">
          <p>
            {filter !== "all"
              ? `None of the places within 8 km match "${f.label.toLowerCase()}".`
              : `No ${activity.venue_word}s listed within 8 km${hidden ? " (apart from unnamed ones)" : ""}. OpenStreetMap is thin here.`}
          </p>
          <p>Know one? Add it with its booking link so the next person finds it.</p>
        </div>
      )}

      <ul className="venue-list">
        {visible.map((v) => {
          const air = v.air || {};
          const vd = VERDICT[air.indoor === true ? "go" : air.verdict || "unknown"];
          const isSel = selected === v.id;
          return (
            <li key={v.id} className={`venue ${isSel ? "is-selected" : ""} ${hovered === v.id ? "is-hovered" : ""}`} onMouseEnter={() => onHover?.(v.id)} onMouseLeave={() => onHover?.(null)}>
              <button className="venue__main" aria-expanded={isSel} onClick={() => onSelect(isSel ? null : v.id)}>
                <span className="venue__name">{v.name}</span>
                <span className="venue__meta">
                  {fmtKm(v.distance_km)}
                  {air.indoor === true ? ", indoor" : v.maybe_indoor ? ", may have indoor halls" : air.indoor === false ? ", outdoor" : ""}
                  {v.source === "community" && ", added by a player"}
                  {v.private && ", may be members only"}
                  {v.price_note && `, ${v.price_note}`}
                </span>
                {!isShop && (
                  <span className={`tag tag--${vd.cls}`}>
                    {air.indoor === true ? "Indoor" : vd.label}
                    {air.indoor !== true && air.high != null && <small> up to {Math.round(air.high)}</small>}
                  </span>
                )}
                {isShop && v.opening_hours && <span className="venue__hours">{v.opening_hours}</span>}
              </button>
              {isSel && (
                <div className="venue__links">
                  {v.booking_url && <a className="btn btn--sm" href={v.booking_url} target="_blank" rel="noopener noreferrer">Book</a>}
                  <a className="btn btn--sm btn--line" href={directionsUrl(v)} target="_blank" rel="noopener noreferrer">Directions</a>
                  {v.phone && <a className="pill-link" href={`tel:${v.phone.replace(/[^+0-9]/g, "")}`}>Call</a>}
                  {v.website && <a className="pill-link" href={v.website} target="_blank" rel="noopener noreferrer">Website</a>}
                  {!v.bookable && v.named && !isShop && <a className="pill-link" href={searchBookingUrl(v, areaName)} target="_blank" rel="noopener noreferrer">Find booking</a>}
                  {!isShop && <button className="pill-link" onClick={() => onHostHere(v)}>Post a game here</button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="venues__more">
        {shown.length > limit && (
          <button className="btn btn--line btn--sm" onClick={() => setLimit(limit + PAGE * 2)}>Show {Math.min(PAGE * 2, shown.length - limit)} more</button>
        )}
        {hidden > 0 && (
          <button className="link-btn" onClick={() => setShowUnnamed(!showUnnamed)}>
            {showUnnamed ? "Hide unnamed courts" : `Show ${hidden} unnamed court${hidden > 1 ? "s" : ""}`}
          </button>
        )}
      </div>
    </section>
  );
}
