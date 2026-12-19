export const API_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

async function call(path, opts = {}) {
  if (!API_URL) throw new Error("VITE_API_URL is not set. Add it to frontend/.env.local or the Amplify environment.");
  const res = await fetch(`${API_URL}${path}`, {
    ...opts,
    headers: { "content-type": "application/json", ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export const getDashboard = (region, outage = []) => {
  const q = new URLSearchParams({ region });
  if (outage.length) q.set("outage", outage.join(","));
  return call(`/dashboard?${q}`);
};
export const saveGround = (g) => call("/grounds", { method: "POST", body: JSON.stringify(g) });
export const deleteGround = (id) => call(`/grounds/${encodeURIComponent(id)}`, { method: "DELETE" });

const flag = (sensitive) => (sensitive ? { sensitive: "1" } : {});

export const getPlan = ({ lat, lon, activity, people, when = [], sensitive }) =>
  call(`/plan?${new URLSearchParams({ lat: lat.toFixed(3), lon: lon.toFixed(3), activity, people, when: when.join(","), ...flag(sensitive) })}`);
export const getVenues = ({ lat, lon, activity, sensitive }) =>
  call(`/venues?${new URLSearchParams({ lat: lat.toFixed(3), lon: lon.toFixed(3), activity, ...flag(sensitive) })}`);
