import { useEffect, useState } from "react";
import { getDashboard } from "../api.js";

// Every station across NCR, for the haze layer. Delhi's 30 km radius covers Noida
// and Gurgaon; Greater Noida and Faridabad add the stations further east and south.
let cache = null;
let cachedAt = 0;
let pending = null;
const TTL = 10 * 60 * 1000;

async function loadAll() {
  const results = await Promise.allSettled([getDashboard("delhi"), getDashboard("greater-noida"), getDashboard("faridabad")]);
  const byId = new Map();
  for (const r of results) if (r.status === "fulfilled") for (const s of r.value.stations || []) byId.set(s.id, s);
  if (!byId.size) throw new Error("no stations");
  return [...byId.values()];
}

export default function useStations() {
  const [stations, setStations] = useState(cache || []);
  useEffect(() => {
    let alive = true;
    if (cache && Date.now() - cachedAt < TTL) return;
    pending = pending || loadAll().finally(() => { pending = null; });
    pending
      .then((s) => {
        cache = s;
        cachedAt = Date.now();
        if (alive) setStations(s);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return stations;
}
