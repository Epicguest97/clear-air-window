export const directionsUrl = (v) => `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lon}`;
export const searchBookingUrl = (v, area) =>
  `https://www.google.com/search?q=${encodeURIComponent(`${v.name} ${area || ""} book slot`.trim())}`;

export const VERDICT = {
  go: { label: "Good to go", cls: "go" },
  caution: { label: "Go easy", cls: "caution" },
  avoid: { label: "Too smoggy", cls: "avoid" },
  unknown: { label: "No air data", cls: "unknown" },
};

export const LIMITS = { high: [60, 120], medium: [90, 200], low: [120, 250] };
