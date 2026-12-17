import HazeBar from "./HazeBar.jsx";
import { CONFIDENCE_LABEL, fmtAge, fmtKm } from "../format.js";

export default function GroundList({ grounds, order, scaleMax, selected, onSelect, verdict, onDelete }) {
  const byId = Object.fromEntries(grounds.map((g) => [g.id, g]));
  const ordered = (order || grounds.map((g) => g.id)).map((id) => byId[id]).filter(Boolean);

  return (
    <section className="panel grounds" aria-labelledby="grounds-h">
      <header className="panel__head">
        <h2 id="grounds-h">Grounds right now</h2>
        <p className="panel__sub">PM2.5 in µg/m³. The blur around each bar shows how unsure the estimate is.</p>
      </header>
      {verdict?.text && <p className={`verdict ${verdict.too_close ? "verdict--close" : ""}`}>{verdict.text}</p>}
      <ol className="ground-list">
        {ordered.map((g) => {
          const e = g.estimate;
          const isSel = selected === g.id;
          return (
            <li key={g.id} className={`ground ${isSel ? "is-selected" : ""}`}>
              <button className="ground__main" onClick={() => onSelect(isSel ? null : g.id)} aria-expanded={isSel}>
                <span className="ground__name">{g.name}</span>
                <span className="ground__num">
                  {e.value == null ? "—" : Math.round(e.value)}
                  {e.value != null && <small>{Math.round(e.low)}–{Math.round(e.high)}</small>}
                </span>
                <span className={`conf conf--${e.confidence}`}>{CONFIDENCE_LABEL[e.confidence]}</span>
                <HazeBar est={e} max={scaleMax} />
              </button>
              {isSel && (
                <div className="ground__detail">
                  <p>{e.confidence_reason} {e.advice}</p>
                  {e.contributors.length > 0 && (
                    <table className="based-on">
                      <caption>Based on</caption>
                      <thead>
                        <tr><th>Station</th><th>Distance</th><th>Last reported</th><th>PM2.5</th><th>Weight</th></tr>
                      </thead>
                      <tbody>
                        {e.contributors.slice(0, 5).map((c) => (
                          <tr key={c.station_id}>
                            <td>{c.name}</td>
                            <td>{fmtKm(c.distance_km)}</td>
                            <td>{fmtAge(c.age_min)}</td>
                            <td>{Math.round(c.value)}</td>
                            <td>{Math.round(c.weight_share * 100)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  <button className="link-btn" onClick={() => onDelete(g)}>Remove this ground</button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <HazeBar est={null} max={scaleMax} showScale compact />
    </section>
  );
}
