const KEY = "caw.prefs";

export const ACTIVITIES = [
  { key: "football", label: "Football / turf" },
  { key: "cricket", label: "Cricket" },
  { key: "badminton", label: "Badminton" },
  { key: "basketball", label: "Basketball" },
  { key: "tennis", label: "Tennis" },
  { key: "run", label: "Run or walk" },
  { key: "errands", label: "Groceries & errands" },
];

export const WHEN = [
  { key: "morning", label: "Morning" },
  { key: "afternoon", label: "Afternoon" },
  { key: "evening", label: "Evening" },
];

export const PLACES = [
  { name: "Greater Noida (Knowledge Park)", lat: 28.474, lon: 77.504 },
  { name: "Greater Noida West", lat: 28.6, lon: 77.43 },
  { name: "Noida Sector 62", lat: 28.627, lon: 77.373 },
  { name: "Noida Sector 137 (Expressway)", lat: 28.51, lon: 77.405 },
  { name: "Noida Sector 18", lat: 28.570, lon: 77.321 },
  { name: "South Delhi (Hauz Khas)", lat: 28.549, lon: 77.2 },
  { name: "Central Delhi (Connaught Place)", lat: 28.632, lon: 77.219 },
  { name: "North Delhi (DU North Campus)", lat: 28.688, lon: 77.21 },
  { name: "Dwarka", lat: 28.585, lon: 77.05 },
  { name: "Gurgaon Cyber City", lat: 28.495, lon: 77.089 },
  { name: "Gurgaon Sector 29 / MG Road", lat: 28.469, lon: 77.065 },
  { name: "Gurgaon Sohna Road", lat: 28.42, lon: 77.04 },
  { name: "Gurgaon Golf Course Road", lat: 28.45, lon: 77.1 },
  { name: "Faridabad NIT", lat: 28.392, lon: 77.299 },
  { name: "Faridabad Sector 15–16", lat: 28.403, lon: 77.322 },
  { name: "Greater Faridabad (Neharpar)", lat: 28.396, lon: 77.367 },
  { name: "Ballabgarh", lat: 28.341, lon: 77.325 },
];

const DEFAULTS = { activity: "football", people: 10, home: null, when: [], health: "general", places: [] };

export function loadPrefs() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return { ...DEFAULTS };
  }
}

export function savePrefs(p) {
  localStorage.setItem(KEY, JSON.stringify(p));
}

// ---------------------------------------------------------------- saved places

export const MAX_PLACES = 6;
export const PLACE_NAMES = ["Home", "Office", "College", "Gym"];

const near = (a, b) => a && b && Math.abs(a.lat - b.lat) < 0.002 && Math.abs(a.lon - b.lon) < 0.002;

/** The saved place at this spot (within ~200 m), if any. */
export const savedAt = (places, pt) => (places || []).find((p) => near(p, pt));

export function addPlace(places, name, pt) {
  const rest = (places || []).filter((p) => !near(p, pt) && p.name.toLowerCase() !== name.toLowerCase());
  const place = { id: `pl${Date.now().toString(36)}`, name: name.trim().slice(0, 20), lat: +pt.lat.toFixed(4), lon: +pt.lon.toFixed(4), label: pt.label || "" };
  return [...rest, place].slice(-MAX_PLACES);
}

export const renamePlace = (places, id, name) => places.map((p) => (p.id === id ? { ...p, name: name.trim().slice(0, 20) || p.name } : p));
export const removePlace = (places, id) => places.filter((p) => p.id !== id);

// ---------------------------------------------------------------- shared plan links

/** ?at=lat,lon&a=activity&n=people&w=morning,evening&s=1 -> a plan to show, or null. */
export function readSharedPlan(search = window.location.search) {
  const q = new URLSearchParams(search);
  const at = (q.get("at") || "").split(",").map(Number);
  if (at.length !== 2 || at.some((x) => !Number.isFinite(x))) return null;
  const activity = ACTIVITIES.some((a) => a.key === q.get("a")) ? q.get("a") : "football";
  const when = (q.get("w") || "").split(",").filter((w) => WHEN.some((x) => x.key === w));
  const people = Math.min(60, Math.max(1, parseInt(q.get("n"), 10) || 1));
  return { home: { lat: at[0], lon: at[1], label: q.get("l")?.slice(0, 60) || "Shared spot" }, activity, people, when, health: q.get("s") === "1" ? "sensitive" : "general" };
}

export function sharedPlanUrl(prefs) {
  const q = new URLSearchParams({ view: "plan", at: `${prefs.home.lat.toFixed(3)},${prefs.home.lon.toFixed(3)}`, a: prefs.activity });
  if (prefs.activity !== "errands") q.set("n", prefs.people);
  if (prefs.when?.length) q.set("w", prefs.when.join(","));
  if (prefs.health === "sensitive") q.set("s", "1");
  if (prefs.home.label && !/^(My location|A spot on the map)$/.test(prefs.home.label)) q.set("l", prefs.home.label);
  return `${window.location.origin}${window.location.pathname}?${q}`;
}
