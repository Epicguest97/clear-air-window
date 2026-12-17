import { useState } from "react";
import PlanView from "./plan/PlanView.jsx";
import GroundsView from "./GroundsView.jsx";

const TABS = [
  { id: "plan", label: "Plan an outing" },
  { id: "grounds", label: "Campus grounds" },
];

function initialTab() {
  const t = new URLSearchParams(window.location.search).get("view");
  return TABS.some((x) => x.id === t) ? t : "plan";
}

export default function App() {
  const [tab, setTab] = useState(initialTab);

  function go(id) {
    setTab(id);
    const url = new URL(window.location.href);
    url.searchParams.set("view", id);
    window.history.replaceState(null, "", url);
  }

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><ellipse cx="16" cy="16" rx="13" ry="15" fill="#2F6B45" /><rect x="14" y="8" width="4" height="16" rx="1" fill="#E3E6E1" /></svg>
          <span>Clear Air Window</span>
        </div>
        <nav className="tabs" aria-label="Sections">
          {TABS.map((t) => (
            <button key={t.id} className="tab" aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>{t.label}</button>
          ))}
        </nav>
      </header>
      {tab === "plan" ? <PlanView /> : <GroundsView />}
    </div>
  );
}
