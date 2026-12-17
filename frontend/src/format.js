export function ageMinutes(iso, now = Date.now()) {
  if (!iso) return null;
  return Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
}

export function fmtAge(min) {
  if (min == null) return "never";
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 3 && m) return `${h} h ${m} min ago`;
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export function fmtKm(d) {
  return d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(1)} km`;
}

export function freshness(min) {
  if (min == null) return "unknown";
  if (min <= 60) return "fresh";
  if (min <= 240) return "aging";
  return "stale";
}

export const BANDS = [
  { max: 30, key: "good", label: "Good" },
  { max: 60, key: "satisfactory", label: "Satisfactory" },
  { max: 90, key: "moderate", label: "Moderate" },
  { max: 120, key: "poor", label: "Poor" },
  { max: 250, key: "very_poor", label: "Very poor" },
  { max: Infinity, key: "severe", label: "Severe" },
];

export function bandFor(v) {
  if (v == null) return { key: "unknown", label: "No data" };
  return BANDS.find((b) => v <= b.max);
}

export const CONFIDENCE_LABEL = {
  high: "Close, fresh reading",
  medium: "Nearby readings",
  low: "Distant or old readings",
  none: "No usable readings",
};
