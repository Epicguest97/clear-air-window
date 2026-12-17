import { bandFor } from "../format.js";

function hourLabel(h) {
  if (h === 0) return "12a";
  if (h === 12) return "12p";
  return h < 12 ? `${h}a` : `${h - 12}p`;
}

// 24 hours as columns. Each column's blurred cloud spans the likely range; the solid
// core is the central estimate. The best window for the chosen activity is outlined.
export default function HourStrip({ hourly, best, limits }) {
  const max = Math.max(150, Math.ceil(Math.max(0, ...hourly.map((h) => h.high || 0)) / 50) * 50);
  const bestSet = new Set();
  if (best) {
    for (const h of hourly) if (h.start >= best.start && h.start < best.end) bestSet.add(h.key);
  }
  const y = (v) => `${Math.min(100, (v / max) * 100)}%`;

  return (
    <figure className="hours">
      <div className="hours__plot">
        {limits && (
          <>
            <span className="hours__limit" style={{ bottom: y(limits[0]) }}><em>fine below {limits[0]}</em></span>
            <span className="hours__limit hours__limit--bad" style={{ bottom: y(limits[1]) }}><em>avoid above {limits[1]}</em></span>
          </>
        )}
        {hourly.map((h, i) => {
          const band = bandFor(h.value);
          const newDay = i > 0 && h.day !== hourly[i - 1].day;
          const half = h.value != null ? h.high - h.value : 0;
          return (
            <div key={h.key} className={`hours__col ${bestSet.has(h.key) ? "is-best" : ""} ${newDay ? "is-newday" : ""}`}
              title={h.value == null ? "No data" : `${h.day} ${hourLabel(h.hour)}: likely ${Math.round(h.low)}–${Math.round(h.high)} µg/m³${h.projected ? " (projected)" : ""}`}>
              {h.value != null && (
                <>
                  <span className={`hours__cloud fill--${band.key}`} style={{ bottom: y(h.low), height: `${((h.high - h.low) / max) * 100}%`, filter: `blur(${Math.min(6, 1 + half / 30)}px)` }} />
                  <span className={`hours__core fill--${band.key}`} style={{ bottom: y(Math.max(0, h.value - half * 0.3)), height: `${Math.max(1.5, ((half * 0.6) / max) * 100)}%` }} />
                </>
              )}
              {newDay && <span className="hours__day">Tomorrow</span>}
            </div>
          );
        })}
      </div>
      <div className="hours__wx" aria-hidden="true">
        {hourly.map((h) => {
          const w = h.weather || {};
          const fog = w.visibility_m != null && w.visibility_m < 1000;
          return (
            <span key={h.key} className={`${w.dark ? "is-dark" : ""} ${fog ? "is-fog" : ""}`} title={w.temp_c != null ? `${Math.round(w.temp_c)}°C${fog ? ", fog" : ""}${w.dark ? ", dark" : ""}` : ""}>
              {w.temp_c != null && h.hour % 3 === 0 ? `${Math.round(w.temp_c)}°` : ""}
            </span>
          );
        })}
      </div>
      <div className="hours__axis" aria-hidden="true">
        {hourly.map((h, i) => <span key={h.key}>{i === 0 ? "Now" : h.hour % 3 === 0 ? hourLabel(h.hour) : ""}</span>)}
      </div>
      {hourly.some((h) => h.weather) && (
        <p className="hours__legend" aria-hidden="true">
          <span className="lg lg--dark" />Dark <span className="lg lg--fog" />Fog (under 1 km visibility) <span className="lg lg--temp">12°</span>Temperature
        </p>
      )}
      <figcaption className="sr-only">
        Hourly PM2.5 outlook for the next 24 hours.
        {hourly.filter((h) => h.value != null).map((h) => ` ${h.day} ${hourLabel(h.hour)}: ${Math.round(h.low)} to ${Math.round(h.high)}.`).join("")}
      </figcaption>
    </figure>
  );
}
