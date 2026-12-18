import { bandFor } from "../format.js";

export function hourLabel(h) {
  if (h === 0) return "12 am";
  if (h === 12) return "12 pm";
  return h < 12 ? `${h} am` : `${h - 12} pm`;
}

const short = (h) => hourLabel(h).replace(" ", "");

/**
 * The next 24 hours drawn as a sky. Night hours are dark, foggy hours are grainy,
 * and the smog sits in each hour as a cloud: blurred over its likely range, more
 * blurred the less certain it is. The best window for the activity is a sharp cut-out.
 */
export default function SkyBand({ hourly, best, limits, compact = false }) {
  const max = Math.max(150, Math.ceil(Math.max(0, ...hourly.map((h) => h.high || 0)) / 50) * 50);
  const y = (v) => `${Math.min(100, (v / max) * 100)}%`;
  const first = best ? hourly.findIndex((h) => h.start >= best.start) : -1;
  const span = best ? hourly.filter((h) => h.start >= best.start && h.start < best.end).length : 0;
  const tomorrow = hourly.findIndex((h, i) => i > 0 && h.day !== hourly[i - 1].day);

  return (
    <figure className={`sky ${compact ? "sky--compact" : ""}`}>
      <div className="sky__band" style={{ "--n": hourly.length }}>
        {hourly.map((h, i) => {
          const w = h.weather || {};
          const fog = w.visibility_m != null && w.visibility_m < 1000;
          const band = bandFor(h.value);
          const half = h.value != null ? (h.high - h.low) / 2 : 0;
          return (
            <div
              key={h.key}
              className={`sky__hour ${w.dark ? "is-dark" : ""} ${fog ? "is-fog" : ""} ${i === tomorrow ? "is-newday" : ""}`}
              style={{ gridColumn: i + 1 }}
              title={h.value == null ? `${h.day} ${hourLabel(h.hour)}: no data` : `${h.day} ${hourLabel(h.hour)}: likely ${Math.round(h.low)}–${Math.round(h.high)} µg/m³${fog ? ", fog" : ""}${w.dark ? ", dark" : ""}`}
            >
              {h.value != null && (
                <>
                  <span className={`sky__cloud fill--${band.key}`} style={{ bottom: y(h.low), height: `${((h.high - h.low) / max) * 100}%`, filter: `blur(${Math.min(7, 1.5 + half / 25)}px)` }} />
                  <span className={`sky__core fill--${band.key}`} style={{ bottom: y(Math.max(0, h.value - 3)), height: "6px" }} />
                </>
              )}
            </div>
          );
        })}
        {first >= 0 && span > 0 && (
          <div className="sky__window" style={{ gridColumn: `${first + 1} / span ${span}` }} aria-hidden="true">
            {span >= 3 && <span>Best</span>}
          </div>
        )}
        {limits && !compact && (
          <>
            <span className="sky__limit" style={{ bottom: y(limits[0]) }}><em>fine below {limits[0]}</em></span>
            <span className="sky__limit sky__limit--bad" style={{ bottom: y(limits[1]) }}><em>avoid above {limits[1]}</em></span>
          </>
        )}
      </div>
      <div className="sky__axis" aria-hidden="true" style={{ "--n": hourly.length }}>
        {hourly.map((h, i) => (
          <span key={h.key} className={`${i === tomorrow ? "is-newday" : ""} ${i === 0 || i === tomorrow || h.hour % 6 === 0 ? "is-major" : ""}`}>
            {i === 0 ? "Now" : i === tomorrow ? "Tmrw" : h.hour % 3 === 0 ? short(h.hour) : ""}
          </span>
        ))}
      </div>
      {!compact && hourly.some((h) => h.weather?.temp_c != null) && (
        <div className="sky__axis sky__axis--temp" aria-hidden="true" style={{ "--n": hourly.length }}>
          {hourly.map((h) => <span key={h.key}>{h.hour % 3 === 0 && h.weather?.temp_c != null ? `${Math.round(h.weather.temp_c)}°` : ""}</span>)}
        </div>
      )}
      {!compact && (
        <p className="sky__key" aria-hidden="true">
          <span><i className="sky__swatch sky__swatch--best" />Best window</span>
          <span><i className="sky__swatch sky__swatch--dark" />Dark</span>
          <span><i className="sky__swatch sky__swatch--fog" />Fog under 1 km</span>
          <span><i className="sky__swatch sky__swatch--blur" />Blur shows how unsure the estimate is</span>
        </p>
      )}
      <figcaption className="sr-only">
        Hourly PM2.5 outlook.
        {hourly.filter((h) => h.value != null).map((h) => ` ${h.day} ${hourLabel(h.hour)}: ${Math.round(h.low)} to ${Math.round(h.high)}.`).join("")}
      </figcaption>
    </figure>
  );
}
