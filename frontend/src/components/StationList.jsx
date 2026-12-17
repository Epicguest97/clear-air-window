import { ageMinutes, fmtAge, freshness } from "../format.js";

export default function StationList({ regionName, stations, outage, onToggleOutage, nowTick }) {
  const rows = stations
    .map((s) => ({ ...s, age: ageMinutes(s.reported_at, nowTick) }))
    .sort((a, b) => (a.age ?? 1e9) - (b.age ?? 1e9));
  const stale = rows.filter((s) => freshness(s.age) === "stale" || s.stuck).length;

  return (
    <section className="panel stations" aria-labelledby="stations-h">
      <header className="panel__head">
        <h2 id="stations-h">When each station last reported</h2>
        <p className="panel__sub">
          {rows.length} stations within 30 km of {regionName}{stale ? `, ${stale} silent or faulty` : ""}. Readings older than 12 hours, and sensors stuck on one number, are left out.
        </p>
      </header>
      <ul className="station-list">
        {rows.map((s) => {
          const f = s.stuck ? "stuck" : freshness(s.age);
          const off = outage.includes(s.id);
          return (
            <li key={s.id} className={`station station--${f}`}>
              <span className="station__dot" aria-hidden="true" />
              <span className="station__name">{s.name}</span>
              <span className="station__age">
                {s.stuck ? "Stuck on one value" : fmtAge(s.age)}
                {off && <em> (simulated)</em>}
              </span>
              <span className="station__val">{s.value == null ? "—" : Math.round(s.value)}</span>
              <button className="chip" aria-pressed={off} onClick={() => onToggleOutage(s.id)}>
                {off ? "Bring back online" : "Simulate outage"}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
