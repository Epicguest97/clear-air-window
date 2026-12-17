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

export const getDashboard = (outage = []) =>
  call(`/dashboard${outage.length ? `?outage=${encodeURIComponent(outage.join(","))}` : ""}`);
export const saveGround = (g) => call("/grounds", { method: "POST", body: JSON.stringify(g) });
export const deleteGround = (id) => call(`/grounds/${encodeURIComponent(id)}`, { method: "DELETE" });
