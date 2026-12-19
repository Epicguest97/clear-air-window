import { VERDICT } from "./links.js";

const short = (d) => (d === "Today" || d === "Tomorrow" ? d : d.slice(0, 3));

/** Today, tomorrow and the day after: the likely range in the activity's hours and that day's best window. */
export default function DaysOutlook({ days, activity }) {
  if (!days?.length) return null;
  const top = Math.max(150, ...days.map((d) => d.high));
  return (
    <section className="days" aria-labelledby="days-h">
      <h2 id="days-h" className="answer__lead">Next 3 days</h2>
      <ol className="days__list">
        {days.map((d) => {
          const vd = VERDICT[d.best?.verdict || d.verdict] || VERDICT.unknown;
          return (
            <li key={d.date} className="day">
              <p className="day__name">{short(d.day)}</p>
              <p className="day__best">
                {d.best ? (d.best.now ? "Now" : d.best.label) : "No window"}
                <small>{d.best ? "best time" : "nothing fits your times"}</small>
              </p>
              {d.best && <span className={`tag tag--${vd.cls}`}>{Math.round(d.best.low)}–{Math.round(d.best.high)}</span>}
              <div className="day__range" role="img" aria-label={`PM2.5 during the day from about ${Math.round(d.low)} to ${Math.round(d.high)}`}>
                <i className={`fill--${d.band.key}`} style={{ left: `${(d.low / top) * 100}%`, width: `${Math.max(3, ((d.high - d.low) / top) * 100)}%` }} />
              </div>
              <p className="day__wx">
                {d.temp_min != null && <span>{d.temp_min}–{d.temp_max}°C</span>}
                {d.fog && <span className="day__flag">Fog</span>}
                {d.rain && <span className="day__flag">Rain</span>}
              </p>
            </li>
          );
        })}
      </ol>
      <p className="field__hint">
        Bars show the likely PM2.5 range during {activity.key === "errands" ? "shop hours" : "playing hours"}. Later days are projections, so their ranges are wider.
      </p>
    </section>
  );
}
