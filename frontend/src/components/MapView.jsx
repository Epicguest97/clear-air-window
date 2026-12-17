import { useEffect, useRef } from "react";
import L from "leaflet";
import { ageMinutes, fmtAge, freshness } from "../format.js";

const FRESH_STYLE = {
  fresh: { color: "#1E292D", fillColor: "#1E292D", fillOpacity: 0.85, dashArray: null },
  aging: { color: "#1E292D", fillColor: "#1E292D", fillOpacity: 0.35, dashArray: null },
  stale: { color: "#5D6A6E", fillColor: "#ffffff", fillOpacity: 0.2, dashArray: "2 3" },
  stuck: { color: "#B6452C", fillColor: "#ffffff", fillOpacity: 0.2, dashArray: "2 3" },
  unknown: { color: "#5D6A6E", fillColor: "#ffffff", fillOpacity: 0.2, dashArray: "2 3" },
};

export default function MapView({ region, stations, grounds, selected, onSelect, addMode, onPick, pending, nowTick }) {
  const el = useRef(null);
  const map = useRef(null);
  const layers = useRef(null);
  const cb = useRef({});
  cb.current = { onSelect, onPick, addMode };

  useEffect(() => {
    map.current = L.map(el.current, { zoomControl: true, scrollWheelZoom: false }).setView(region.center, region.zoom);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 18,
      className: "tiles-muted",
    }).addTo(map.current);
    layers.current = L.layerGroup().addTo(map.current);
    map.current.on("click", (e) => {
      if (cb.current.addMode) cb.current.onPick({ lat: e.latlng.lat, lon: e.latlng.lng });
    });
    return () => map.current.remove();
  }, []);

  useEffect(() => {
    map.current.setView(region.center, region.zoom, { animate: false });
  }, [region.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    el.current.classList.toggle("is-picking", addMode);
  }, [addMode]);

  useEffect(() => {
    const lg = layers.current;
    lg.clearLayers();
    const sel = grounds.find((g) => g.id === selected);

    if (sel) {
      for (const c of sel.estimate.contributors) {
        const st = stations.find((s) => s.id === c.station_id);
        if (!st) continue;
        if (c.weight_share < 0.03) continue;
        L.polyline([[sel.lat, sel.lon], [st.lat, st.lon]], {
          color: "#1E292D",
          weight: 2 + c.weight_share * 8,
          opacity: 0.45 + c.weight_share * 0.55,
          dashArray: c.age_min > 240 ? "4 6" : null,
          lineCap: "round",
          interactive: false,
        }).addTo(lg);
      }
    }

    for (const s of stations) {
      const age = ageMinutes(s.reported_at, nowTick);
      const f = s.stuck ? "stuck" : freshness(age);
      L.circleMarker([s.lat, s.lon], { radius: 6, weight: 1.5, ...FRESH_STYLE[f] })
        .bindTooltip(`${s.name}: ${s.value == null ? "no value" : Math.round(s.value)}, ${s.stuck ? "stuck sensor" : `reported ${fmtAge(age)}`}`)
        .addTo(lg);
    }

    for (const g of grounds) {
      const isSel = g.id === selected;
      const icon = L.divIcon({
        className: "",
        html: `<span class="pin ${isSel ? "pin--sel" : ""} pin--${g.estimate.confidence}"><span class="pin__oval"></span><span class="pin__label">${escapeHtml(g.name)}</span></span>`,
        iconSize: [22, 26],
        iconAnchor: [11, 13],
      });
      L.marker([g.lat, g.lon], { icon, keyboard: true, title: g.name, zIndexOffset: isSel ? 1000 : 500 })
        .on("click", () => cb.current.onSelect(isSel ? null : g.id))
        .addTo(lg);
    }

    if (pending) {
      L.circleMarker([pending.lat, pending.lon], { radius: 9, color: "#2F6B45", weight: 3, fillOpacity: 0.1 }).addTo(lg);
    }
  }, [stations, grounds, selected, pending, nowTick]);

  useEffect(() => {
    const g = grounds.find((x) => x.id === selected);
    if (!g) return;
    const pts = [[g.lat, g.lon]];
    for (const c of g.estimate.contributors) {
      const st = stations.find((s) => s.id === c.station_id);
      if (st && c.weight_share >= 0.03) pts.push([st.lat, st.lon]);
    }
    if (pts.length > 1) map.current.fitBounds(pts, { padding: [40, 40], maxZoom: 14 });
    else map.current.panTo([g.lat, g.lon], { animate: true });
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="map-wrap">
      <div ref={el} className="map" role="application" aria-label="Map of grounds and air-quality stations" />
      <ul className="map-key" aria-label="Map key">
        <li><span className="k k--fresh" />Reported in the last hour</li>
        <li><span className="k k--aging" />1 to 4 hours ago</li>
        <li><span className="k k--stale" />Silent for over 4 hours</li>
        <li><span className="k k--ground" />Ground</li>
      </ul>
    </div>
  );
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
