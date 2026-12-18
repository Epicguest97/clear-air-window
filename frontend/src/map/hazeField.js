// A continuous PM2.5 surface over NCR, drawn to a small canvas and laid on the map
// as an image. Each pixel is the trust-weighted mean of nearby stations, using the
// same weights as the backend estimate: distance 1/(1+(d/2 km)²) and freshness
// exp(-age/3 h). Where the nearest station is far away the surface fades out, so the
// map never paints confident colour over places nobody is measuring.

export const FIELD_BOUNDS = [76.75, 28.18, 77.8, 28.95]; // west, south, east, north

// Continuous AQI ramp (value, [r,g,b]); between stops the colour is interpolated.
const RAMP = [
  [0, [46, 158, 91]],
  [30, [46, 158, 91]],
  [60, [141, 179, 58]],
  [90, [217, 178, 30]],
  [120, [232, 129, 42]],
  [200, [210, 68, 47]],
  [300, [126, 30, 51]],
];

function colour(v) {
  if (v <= RAMP[0][0]) return RAMP[0][1];
  for (let i = 1; i < RAMP.length; i++) {
    const [v1, c1] = RAMP[i];
    if (v <= v1) {
      const [v0, c0] = RAMP[i - 1];
      const t = (v - v0) / (v1 - v0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return RAMP[RAMP.length - 1][1];
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function renderHazeField(stations, width = 260) {
  const [w, s, e, n] = FIELD_BOUNDS;
  const kx = 111.32 * Math.cos((28.55 * Math.PI) / 180);
  const ky = 110.57;
  const height = Math.round((width * ((n - s) * ky)) / ((e - w) * kx));
  const pts = stations
    .filter((p) => p.value != null && p.lat != null && !p.stuck && (p.age_min == null || p.age_min <= 12 * 60))
    .map((p) => ({ x: p.lon * kx, y: p.lat * ky, v: p.value, fresh: Math.exp(-(p.age_min || 0) / 180) }));
  if (!pts.length) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(width, height);
  const dLon = (e - w) / width;
  const dLat = (n - s) / height;

  for (let j = 0; j < height; j++) {
    const lat = n - (j + 0.5) * dLat;
    const py = lat * ky;
    for (let i = 0; i < width; i++) {
      const px = (w + (i + 0.5) * dLon) * kx;
      let sw = 0, sv = 0, dmin = Infinity;
      for (const p of pts) {
        const d = Math.hypot(p.x - px, p.y - py);
        if (d < dmin) dmin = d;
        const wt = (p.fresh / (1 + (d / 2) ** 2));
        sw += wt;
        sv += wt * p.v;
      }
      const v = sv / sw;
      const [r, g, b] = colour(v);
      // Fade with distance to the nearest station: solid within ~3 km, gone past ~14 km.
      const a = 1 - smooth(3, 14, dmin);
      const k = (j * width + i) * 4;
      img.data[k] = r;
      img.data[k + 1] = g;
      img.data[k + 2] = b;
      img.data[k + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    url: canvas.toDataURL("image/png"),
    coordinates: [[w, n], [e, n], [e, s], [w, s]],
  };
}
