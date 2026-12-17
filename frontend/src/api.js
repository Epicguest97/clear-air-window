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

// A random id kept in this browser so you can join a game once and see games you posted.
// It is not linked to your name or location.
export function clientId() {
  let id = localStorage.getItem("caw.client");
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/[^A-Za-z0-9-]/g, "");
    localStorage.setItem("caw.client", id);
  }
  return id;
}

const withClient = (opts = {}) => ({ ...opts, headers: { "x-client-id": clientId(), ...(opts.headers || {}) } });

export const getPlan = ({ lat, lon, activity, people, when = [] }) =>
  call(`/plan?${new URLSearchParams({ lat: lat.toFixed(3), lon: lon.toFixed(3), activity, people, when: when.join(",") })}`, withClient());
export const getVenues = ({ lat, lon, activity }) =>
  call(`/venues?${new URLSearchParams({ lat: lat.toFixed(3), lon: lon.toFixed(3), activity })}`, withClient());
export const getGames = ({ lat, lon, activity }) =>
  call(`/games?${new URLSearchParams({ lat: lat.toFixed(3), lon: lon.toFixed(3), ...(activity ? { activity } : {}) })}`, withClient());
export const postGame = (g) => call("/games", withClient({ method: "POST", body: JSON.stringify(g) }));
export const joinGame = (id) => call(`/games/${id}/join`, withClient({ method: "POST" }));
export const leaveGame = (id) => call(`/games/${id}/leave`, withClient({ method: "POST" }));
export const cancelGame = (id) => call(`/games/${id}`, withClient({ method: "DELETE" }));
export const postVenue = (v) => call("/venues", withClient({ method: "POST", body: JSON.stringify(v) }));
