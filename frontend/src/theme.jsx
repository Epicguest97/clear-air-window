import { useEffect, useState } from "react";

// "light" | "dark", or nothing saved = follow the system setting.
const KEY = "caw.theme";
const media = () => window.matchMedia("(prefers-color-scheme: dark)");
const EVENT = "caw-theme";
const BAR = { light: "#FAFBFB", dark: "#161E26" };

export function savedTheme() {
  const t = localStorage.getItem(KEY);
  return t === "light" || t === "dark" ? t : null;
}

export const currentTheme = () => savedTheme() || (media().matches ? "dark" : "light");

export function applyTheme() {
  const t = currentTheme();
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR[t]);
  return t;
}

export function setTheme(t) {
  if (t) localStorage.setItem(KEY, t);
  else localStorage.removeItem(KEY);
  applyTheme();
  window.dispatchEvent(new Event(EVENT));
}

/** The theme in effect, kept in step with the toggle and with the system setting. */
export function useTheme() {
  const [theme, set] = useState(currentTheme);
  useEffect(() => {
    const sync = () => set(applyTheme());
    const mq = media();
    window.addEventListener(EVENT, sync);
    mq.addEventListener("change", sync);
    return () => { window.removeEventListener(EVENT, sync); mq.removeEventListener("change", sync); };
  }, []);
  return theme;
}

export function ThemeToggle() {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className="theme-btn" onClick={() => setTheme(next)} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      {theme === "dark" ? (
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6Z" /></svg>
      )}
    </button>
  );
}
