import { useState } from "react";
import PlanView from "./plan/PlanView.jsx";
import GroupView from "./group/GroupView.jsx";
import GroundsView from "./GroundsView.jsx";

const TABS = [
  { id: "plan", label: "Just me" },
  { id: "group", label: "With a group" },
  { id: "grounds", label: "Campus grounds" },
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
  }

  return (
    <div className="app">
      <header className="bar">
        <a className="brand" href="?view=plan" onClick={(e) => { e.preventDefault(); go("plan"); }}>
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
            <rect x="1" y="1" width="30" height="30" rx="7" fill="#17212B" />
            <rect x="6" y="6" width="9" height="9" rx="1.5" fill="#2E5BDB" />
            <rect x="17" y="6" width="9" height="9" rx="1.5" fill="#B9A98A" opacity=".8" />
            <rect x="6" y="17" width="9" height="9" rx="1.5" fill="#B9A98A" opacity=".55" />
            <rect x="17" y="17" width="9" height="9" rx="1.5" fill="#B9A98A" opacity=".8" />
          </svg>
          <span>Clear Air Window</span>
        </a>
        <nav className="bar__nav" aria-label="Views">
          {TABS.map((t) => (
            <button key={t.id} className="bar__tab" aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>{t.label}</button>
          ))}
        </nav>
      </header>
      <main className="app__main">
        {tab === "plan" && <PlanView onGroup={() => go("group")} />}
        {tab === "group" && <GroupView />}
        {tab === "grounds" && <GroundsView />}
      </main>
    </div>
  );
}
