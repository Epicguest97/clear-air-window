import { bandFor } from "../format.js";

export default function WindowGrid({ windows, grounds }) {
  if (!windows || !windows.slots.length) return null;
  const rec = windows.recommendation;
  const days = [...new Set(windows.slots.map((s) => s.day))];

  return (
    <section className="panel windows" aria-labelledby="windows-h">
      <header className="panel__head">
        <h2 id="windows-h">Practice slots</h2>
        <p className="panel__sub">Worst likely PM2.5 for each slot. Later slots are projected from each area's usual daily smog cycle, so they are less certain.</p>
      </header>
      <div className="grid-scroll">
        <table className="slot-grid">
          <thead>
            <tr>
              <th rowSpan="2" scope="col">Ground</th>
              {days.map((d) => (
                <th key={d} colSpan={windows.slots.filter((s) => s.day === d).length} scope="colgroup" className="day">{d}</th>
              ))}
            </tr>
            <tr>
              {windows.slots.map((s) => (
                <th key={s.key} scope="col">{s.label}{s.in_progress ? " (now)" : ""}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grounds.map((g) => (
              <tr key={g.id}>
                <th scope="row">{g.name}</th>
                {windows.slots.map((s) => {
                  const c = windows.cells[g.id]?.[s.key];
                  const isRec = rec && rec.ground_id === g.id && rec.slot_key === s.key;
                  const band = bandFor(c?.high);
                  return (
                    <td key={s.key} className={`cell fill--${band.key} ${isRec ? "is-rec" : ""}`} title={c?.advice || ""}>
                      {c?.value == null ? "—" : (
                        <>
                          <b>{Math.round(c.high)}</b>
                          <span>{Math.round(c.low)}–{Math.round(c.high)}</span>
                        </>
                      )}
                      {isRec && <em className="sr-only">Recommended</em>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
