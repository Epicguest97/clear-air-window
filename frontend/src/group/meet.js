// Geometry for finding a fair place for a group. Distances are straight-line
// (as the crow flies); road distance in NCR is usually 1.3–1.5× this.

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;

export function km(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * The geometric median: the point with the least total distance to everyone
 * (Weiszfeld's algorithm on a local flat projection; fine at city scale).
 */
export function middlePoint(points) {
  if (!points.length) return null;
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const kx = 111.32 * Math.cos(rad(lat0));
  const ky = 110.57;
  const xy = points.map((p) => [p.lon * kx, p.lat * ky]);
  let [x, y] = xy.reduce(([sx, sy], [px, py]) => [sx + px / xy.length, sy + py / xy.length], [0, 0]);
  for (let i = 0; i < 200; i++) {
    let nx = 0, ny = 0, w = 0;
    for (const [px, py] of xy) {
      const d = Math.hypot(px - x, py - y);
      if (d < 1e-6) return { lat: py / ky, lon: px / kx };
      nx += px / d; ny += py / d; w += 1 / d;
    }
    const [ox, oy] = [x, y];
    x = nx / w; y = ny / w;
    if (Math.hypot(x - ox, y - oy) < 1e-4) break;
  }
  return { lat: y / ky, lon: x / kx };
}

/**
 * Rank venues for a group.
 *  "fair":  smallest longest trip first (nobody gets stuck with a long ride)
 *  "total": least travel for the group as a whole
 * Near-ties (within 50 m) go to the venue with better air.
 */
const AIR_RANK = { go: 0, caution: 1, unknown: 2, avoid: 3 };

export function rankVenues(venues, people, mode = "fair") {
  const rows = venues.map((v) => {
    const legs = people.map((p) => ({ person: p, km: km(p, v) }));
    const total = legs.reduce((s, l) => s + l.km, 0);
    const longest = Math.max(...legs.map((l) => l.km));
    const air = v.air?.indoor === true ? 0 : AIR_RANK[v.air?.verdict || "unknown"];
    return { venue: v, legs, total, longest, air };
  });
  const key = mode === "fair" ? (r) => [r.longest, r.total] : (r) => [r.total, r.longest];
  rows.sort((a, b) => {
    const [a1, a2] = key(a);
    const [b1, b2] = key(b);
    if (Math.abs(a1 - b1) > 0.05) return a1 - b1;
    if (a.air !== b.air) return a.air - b.air;
    return a2 - b2;
  });
  return rows;
}

// Share a group as a link. Names and spots rounded to ~100 m; nothing is stored on a server.
export function encodeGroup(g) {
  const compact = { a: g.activity, w: g.when, ...(g.health === "sensitive" ? { s: 1 } : {}), p: g.people.filter((p) => p.lat != null).map((p) => [p.name, +p.lat.toFixed(3), +p.lon.toFixed(3), p.label || ""]) };
  return btoa(unescape(encodeURIComponent(JSON.stringify(compact)))).replace(/=+$/, "");
}

export function decodeGroup(s) {
  try {
    const c = JSON.parse(decodeURIComponent(escape(atob(s))));
    return {
      activity: c.a || "football",
      when: Array.isArray(c.w) ? c.w : [],
      health: c.s ? "sensitive" : "general",
      people: (c.p || []).slice(0, 12).map(([name, lat, lon, label], i) => ({ id: `p${i}-${Date.now()}`, name: String(name).slice(0, 24), lat: +lat, lon: +lon, label: String(label || "").slice(0, 60) })),
    };
  } catch {
    return null;
  }
}
