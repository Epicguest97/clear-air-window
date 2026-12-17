import { useEffect, useRef } from "react";
import L from "leaflet";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export default function PlanMap({ home, venues, games, selected, onSelect, pickMode, onPick, pendingPoint }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const cb = useRef({});
  cb.current = { onSelect, onPick, pickMode };

  useEffect(() => {
    map.current = L.map(el.current, { scrollWheelZoom: false }).setView(home ? [home.lat, home.lon] : [28.55, 77.35], home ? 13 : 10);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 18,
      className: "tiles-muted",
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    map.current.on("click", (e) => {
      if (cb.current.pickMode) cb.current.onPick({ lat: e.latlng.lat, lon: e.latlng.lng });
    });
    return () => map.current.remove();
  }, []);

  useEffect(() => {
    if (home) map.current.setView([home.lat, home.lon], 13);
  }, [home?.lat, home?.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    el.current.classList.toggle("is-picking", !!pickMode);
  }, [pickMode]);

  useEffect(() => {
    const lg = layer.current;
    lg.clearLayers();
    for (const v of venues) {
      const isSel = v.id === selected;
      const vd = v.air?.indoor === true ? "indoor" : v.air?.verdict || "unknown";
      const icon = L.divIcon({
        className: "",
        html: `<span class="vpin vpin--${vd} ${isSel ? "vpin--sel" : ""} ${v.named || v.source === "community" ? "" : "vpin--faint"}"><span class="vpin__dot"></span>${isSel ? `<span class="pin__label">${esc(v.name)}</span>` : ""}</span>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      L.marker([v.lat, v.lon], { icon, title: v.name, zIndexOffset: isSel ? 900 : 0 }).on("click", () => cb.current.onSelect(v.id)).addTo(lg);
    }
    for (const g of games) {
      const icon = L.divIcon({ className: "", html: `<span class="gpin" title="Open game">${g.spots_left}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
      L.marker([g.lat, g.lon], { icon, title: `${g.venue_name}: ${g.spots_left} spots left`, zIndexOffset: 800 }).addTo(lg);
    }
    if (home) {
      const icon = L.divIcon({ className: "", html: `<span class="hpin" aria-label="You"><span>You</span></span>`, iconSize: [34, 20], iconAnchor: [17, 10] });
      L.marker([home.lat, home.lon], { icon, zIndexOffset: 1000, interactive: false }).addTo(lg);
      L.circle([home.lat, home.lon], { radius: 8000, color: "#2F6B45", weight: 1, dashArray: "4 6", fill: false, interactive: false }).addTo(lg);
    }
    if (pendingPoint) {
      L.circleMarker([pendingPoint.lat, pendingPoint.lon], { radius: 10, color: "#1E292D", weight: 3, fillOpacity: 0.1 }).addTo(lg);
    }
  }, [venues, games, selected, home, pendingPoint]);

  useEffect(() => {
    const v = venues.find((x) => x.id === selected);
    if (v && home) map.current.fitBounds([[home.lat, home.lon], [v.lat, v.lon]], { padding: [50, 50], maxZoom: 15 });
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="map-wrap">
      <div ref={el} className="map map--plan" role="application" aria-label="Map of venues and games near you" />
      <ul className="map-key">
        <li><span className="k k--go" />Good air now</li>
        <li><span className="k k--caution" />Go easy</li>
        <li><span className="k k--avoid" />Too smoggy</li>
        <li><span className="k k--indoor" />Indoor</li>
        <li><span className="k k--game" />Open game</li>
      </ul>
      {pickMode && <p className="map-hint" role="status">Click the map to set {pickMode === "home" ? "where you are" : pickMode === "venue" ? "the new place" : "the game's venue"}.</p>}
    </div>
  );
}
