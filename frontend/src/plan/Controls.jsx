import { ACTIVITIES, WHEN } from "../prefs.js";

// Simple line pictograms, drawn on a 24px grid.
const ICONS = {
  football: <><circle cx="12" cy="12" r="8.5" /><path d="m12 8 3.3 2.4-1.3 3.9h-4l-1.3-3.9Z" /><path d="M12 3.5V8M15.3 10.4l4.2-1.4M14 14.3l2.6 3.6M10 14.3l-2.6 3.6M8.7 10.4 4.5 9" /></>,
  cricket: <><path d="m14.5 3.5 2 2-9.2 9.2-3-1 1-3Z" /><path d="m5.3 13.7-2.3 2.3 1.4 1.4 2.3-2.3" /><circle cx="17.5" cy="16.5" r="2.5" /></>,
  badminton: <><path d="M8 4h8l-2 9h-4Z" /><path d="M10.5 4 11 13M13.5 4 13 13" /><circle cx="12" cy="17" r="3.5" /></>,
  basketball: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5v17M6 6c2.5 2 2.5 10 0 12M18 6c-2.5 2-2.5 10 0 12" /></>,
  tennis: <><circle cx="12" cy="12" r="8.5" /><path d="M5.5 6.5c3 2.5 3 8.5 0 11M18.5 6.5c-3 2.5-3 8.5 0 11" /></>,
  run: <><circle cx="14.5" cy="4.5" r="2" /><path d="m7 21 3-5 3 2 1-5 3 3h3M10 10l3-2 1 5M13 8l-4-1-3 3" /></>,
  errands: <><path d="M5 8h14l-1.2 12H6.2Z" /><path d="M9 10V7a3 3 0 0 1 6 0v3" /></>,
};

export function ActivityIcon({ k }) {
  return (
    <svg className="act__icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {ICONS[k]}
    </svg>
  );
}

const SHORT = { football: "Football", cricket: "Cricket", badminton: "Badminton", basketball: "Basketball", tennis: "Tennis", run: "Run or walk", errands: "Errands" };

export function ActivityPicker({ value, onChange }) {
  return (
    <fieldset className="field">
      <legend className="field__q">What are you doing?</legend>
      <div className="acts" role="radiogroup">
        {ACTIVITIES.map((a) => (
          <button key={a.key} type="button" role="radio" aria-checked={value === a.key} className="act" onClick={() => onChange(a.key)} title={a.label}>
            <ActivityIcon k={a.key} />
            <span>{SHORT[a.key] || a.label}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function WhenPicker({ value = [], onChange }) {
  return (
    <fieldset className="field">
      <legend className="field__q">When are you free?</legend>
      <div className="seg" role="group">
        <button type="button" className="seg__opt" aria-pressed={!value.length} onClick={() => onChange([])}>Any time</button>
        {WHEN.map((w) => {
          const on = value.includes(w.key);
          return (
            <button key={w.key} type="button" className="seg__opt" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== w.key) : [...value, w.key])}>
              {w.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function PeopleStepper({ value, onChange, min = 1, max = 60 }) {
  const set = (n) => onChange(Math.min(max, Math.max(min, n)));
  return (
    <div className="field field--inline">
      <label className="field__q" htmlFor="people-n">How many of you?</label>
      <div className="stepper">
        <button type="button" aria-label="One fewer" onClick={() => set(value - 1)} disabled={value <= min}>−</button>
        <input id="people-n" type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => set(+e.target.value || min)} />
        <button type="button" aria-label="One more" onClick={() => set(value + 1)} disabled={value >= max}>+</button>
      </div>
    </div>
  );
}

export function HealthPicker({ value = "general", onChange }) {
  const on = value === "sensitive";
  return (
    <label className="health">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? "sensitive" : "general")} />
      <span className="health__box" aria-hidden="true" />
      <span className="health__text">
        <b>Anyone sensitive to smog?</b>
        <small>Asthma, a heart or lung condition, kids, over-65s or pregnancy. We'll use stricter limits.</small>
      </span>
    </label>
  );
}
