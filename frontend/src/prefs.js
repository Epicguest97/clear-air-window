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

export function loadPrefs() {
  try {
    return { activity: "football", people: 10, home: null, when: [], ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return { activity: "football", people: 10, home: null, when: [] };
  }
}

export function savePrefs(p) {
  localStorage.setItem(KEY, JSON.stringify(p));
}
