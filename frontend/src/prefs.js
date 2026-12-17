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

export const PLACES = [
  { name: "Greater Noida (Knowledge Park)", lat: 28.474, lon: 77.504 },
  { name: "Greater Noida West", lat: 28.6, lon: 77.43 },
  { name: "Noida Sector 62", lat: 28.627, lon: 77.373 },
  { name: "Noida Sector 18", lat: 28.570, lon: 77.321 },
  { name: "South Delhi (Hauz Khas)", lat: 28.549, lon: 77.2 },
  { name: "Central Delhi (Connaught Place)", lat: 28.632, lon: 77.219 },
  { name: "North Delhi (DU North Campus)", lat: 28.688, lon: 77.21 },
  { name: "Dwarka", lat: 28.585, lon: 77.05 },
];

export function loadPrefs() {
  try {
    return { activity: "football", people: 10, home: null, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return { activity: "football", people: 10, home: null };
  }
}

export function savePrefs(p) {
  localStorage.setItem(KEY, JSON.stringify(p));
}
