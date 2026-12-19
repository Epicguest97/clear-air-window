import { useState } from "react";
import PlanView from "./plan/PlanView.jsx";
import GroupView from "./group/GroupView.jsx";
import GroundsView from "./GroundsView.jsx";
import { ThemeToggle } from "./theme.jsx";

const TABS = [
  { id: "plan", label: "Just me", icon: <><circle cx="12" cy="7.5" r="3.5" /><path d="M5 20c.8-3.8 3.6-6 7-6s6.2 2.2 7 6" /></> },
  { id: "group", label: "With a group", icon: <><circle cx="8.5" cy="8" r="3" /><circle cx="16.5" cy="9" r="2.5" /><path d="M3 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M14.5 14.3c2.6-.4 5 1 5.8 4.7" /></> },
  { id: "grounds", label: "Campus grounds", short: "Grounds", icon: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M12 5v14M3.5 9.5h3v5h-3M20.5 9.5h-3v5h3" /><circle cx="12" cy="12" r="2" /></> },
];

function initialTab() {
  const t = new URLSearchParams(window.location.search).get("view");
  if (window.location.hash.startsWith("#g=")) return "group";
  return TABS.some((x) => x.id === t) ? t : "plan";
}

export default function App() {
  const [tab, setTab] = useState(initialTab);

  function go(id) {
    setTab(id);
    const url = new URL(window.location.href);
    url.searchParams.set("view", id);
    window.history.replaceState(null, "", url);
    window.scrollTo(0, 0);
  }

  return (
    <div className="app">
      <header className="bar">
        <a className="brand" href="?view=plan" onClick={(e) => { e.preventDefault(); go("plan"); }}>
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
            <rect x="1" y="1" width="30" height="30" rx="7" fill="#17212B" stroke="var(--line)" strokeWidth=".6" />
            <rect x="6" y="6" width="9" height="9" rx="1.5" fill="#2E5BDB" />
            <rect x="17" y="6" width="9" height="9" rx="1.5" fill="#B9A98A" opacity=".8" />
            <rect x="6" y="17" width="9" height="9" rx="1.5" fill="#B9A98A" opacity=".55" />
            <rect x="17" y="17" width="9" height="9" rx="1.5" fill="#B9A98A" opacity=".8" />
          </svg>
          <span>Clear Air Window</span>
        </a>
        <nav className="bar__nav" aria-label="Views">
          {TABS.map((t) => (
            <button key={t.id} className="bar__tab" aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>
              <svg className="bar__icon" viewBox="0 0 24 24" aria-hidden="true">{t.icon}</svg>
              <span className="bar__long">{t.label}</span>
              <span className="bar__short" aria-hidden="true">{t.short || t.label}</span>
            </button>
          ))}
        </nav>
        <ThemeToggle />
      </header>
      <main className="app__main">
        {tab === "plan" && <PlanView onGroup={() => go("group")} />}
        {tab === "group" && <GroupView />}
        {tab === "grounds" && <GroundsView />}
      </main>
    </div>
  );
}
