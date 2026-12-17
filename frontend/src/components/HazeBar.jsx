import { BANDS, bandFor } from "../format.js";

// One estimate drawn on a shared PM2.5 scale. The solid core is where the value most
// likely sits; the blurred haze around it is the uncertainty. Distant or stale data
// means a wider, blurrier bar, so a guess can't pass itself off as a measurement.
export default function HazeBar({ est, max, showScale = false, compact = false }) {
  const pct = (v) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  const has = est && est.value != null;
  const band = bandFor(has ? est.value : null);
  const half = has ? est.high - est.value : 0;
  const blur = has ? Math.min(10, 1 + half / 18) : 0;
  const core = has ? Math.max(1.5, half * 0.35) : 0;

  return (
    <div className={`haze ${compact ? "haze--compact" : ""}`}>
      <div className="haze__track" aria-hidden="true">
        {BANDS.map((b, i) => {
          const lo = i === 0 ? 0 : BANDS[i - 1].max;
          if (lo >= max) return null;
          const hi = Math.min(b.max, max);
          return <span key={b.key} className={`haze__zone zone--${b.key}`} style={{ left: pct(lo), width: `${((hi - lo) / max) * 100}%` }} />;
        })}
        {has && (
          <>
            <span
              className={`haze__cloud fill--${band.key}`}
              style={{ left: pct(est.low), width: `${((est.high - est.low) / max) * 100}%`, filter: `blur(${blur}px)` }}
            />
            <span
              className={`haze__core fill--${band.key}`}
              style={{ left: pct(est.value - core), width: `${((2 * core) / max) * 100}%` }}
            />
            <span className="haze__mark" style={{ left: pct(est.value) }} />
          </>
        )}
      </div>
      {showScale && (
        <div className="haze__scale" aria-hidden="true">
          {[0, 60, 120, 250, 400].filter((t) => t <= max).map((t) => (
            <span key={t} style={{ left: pct(t) }}>{t}</span>
          ))}
        </div>
      )}
      <span className="sr-only">
        {has ? `Estimated ${Math.round(est.value)} micrograms per cubic metre, likely between ${Math.round(est.low)} and ${Math.round(est.high)}.` : "No estimate."}
      </span>
    </div>
  );
}
