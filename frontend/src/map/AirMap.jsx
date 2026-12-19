import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { FIRST_LABEL_LAYER, aqiColorExpr, airStyle } from "./style.js";
import { renderHazeField } from "./hazeField.js";
import { useTheme } from "../theme.jsx";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const NCR = { center: [77.25, 28.55], zoom: 9.5 };
const EMPTY = { type: "FeatureCollection", features: [] };

function stationData(stations = []) {
  return {
    type: "FeatureCollection",
    features: stations
      .filter((s) => s.value != null && s.lat != null && !s.stuck)
      .map((s) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [s.lon, s.lat] },
        properties: { value: s.value, name: s.name, age: s.age_min ?? -1, fresh: s.age_min == null || s.age_min <= 120 ? 1 : 0 },
      })),
  };
}

function linkData(links = []) {
  return {
    type: "FeatureCollection",
    features: links.map((l) => ({
      type: "Feature",
      geometry: { type: "LineString", coordinates: [[l.from[1], l.from[0]], [l.to[1], l.to[0]]] },
      properties: { kind: l.kind || "group", dashed: l.dashed ? 1 : 0, width: l.width ?? 2, opacity: l.opacity ?? 0.9 },
    })),
  };
}

const fmtAge = (m) => (m < 0 ? "" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`);

/**
 * The one map used across the site.
 *  haze     stations [{lat, lon, value, name, age_min}]: drawn as a continuous smog surface
 *  markers  [{key, lat, lon, html, title, z, onClick, onHover}] HTML pins
 *  links    [{from:[lat,lon], to:[lat,lon], kind:"group"|"station", dashed, width}]
 *  fit      [[lat,lon], ...] to frame; refits whenever fitKey changes
 *  pickHint text shown while the next click sets a point; onPick({lat, lon})
 */
// Map overlay colours that sit on the basemap, per theme.
const INK = {
  light: { stationFill: "#FAFBFB", text: "#2C3842", halo: "#FAFBFB", stationLink: "#17212B", casing: "#FAFBFB" },
  dark: { stationFill: "#121920", text: "#D3DAE0", halo: "#121920", stationLink: "#D3DAE0", casing: "#121920" },
};

/** A new map per theme: swapping styles on a live map would drop the overlay layers. */
export default function AirMap(props) {
  const theme = useTheme();
  return <AirMapInner key={theme} theme={theme} {...props} />;
}

function AirMapInner({ theme, haze, markers = [], links = [], fit, fitKey, focus, pickHint, onPick, label, legend, className = "" }) {
  const ink = INK[theme] || INK.light;
  const el = useRef(null);
  const map = useRef(null);
  const live = useRef([]);
  const cb = useRef({});
  const [ready, setReady] = useState(false);
  const [showHaze, setShowHaze] = useState(true);
  cb.current = { onPick, pickHint, fit };

  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current,
      style: airStyle(theme),
      center: focus ? [focus.lon, focus.lat] : NCR.center,
      zoom: focus ? 12.5 : NCR.zoom,
      minZoom: 8.5,
      maxZoom: 17.5,
      maxBounds: [[76.2, 27.8], [78.3, 29.3]],
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    m.on("load", () => {
      m.addSource("stations", { type: "geojson", data: EMPTY });
      m.addSource("links", { type: "geojson", data: EMPTY });
      m.addLayer({
        id: "stations",
        type: "circle",
        source: "stations",
        minzoom: 10,
        paint: {
          "circle-color": ink.stationFill,
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 2, 14, 4],
          "circle-stroke-color": aqiColorExpr(),
          "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 14, 2.5],
          "circle-opacity": ["case", ["==", ["get", "fresh"], 1], 1, 0.5],
          "circle-stroke-opacity": ["case", ["==", ["get", "fresh"], 1], 1, 0.5],
        },
      }, FIRST_LABEL_LAYER);
      m.addLayer({
        id: "station-value",
        type: "symbol",
        source: "stations",
        minzoom: 13,
        layout: { "text-field": ["to-string", ["round", ["get", "value"]]], "text-font": ["Noto Sans Bold"], "text-size": 10, "text-offset": [0, 1.1], "text-anchor": "top" },
        paint: { "text-color": ink.text, "text-halo-color": ink.halo, "text-halo-width": 1.5, "text-opacity": ["case", ["==", ["get", "fresh"], 1], 1, 0.55] },
      });
      const linkPaint = (dashed) => ({
        "line-color": ["match", ["get", "kind"], "station", ink.stationLink, theme === "dark" ? "#7C9BFF" : "#2E5BDB"],
        "line-width": ["get", "width"],
        "line-opacity": ["get", "opacity"],
        ...(dashed ? { "line-dasharray": [1.5, 2] } : {}),
      });
      m.addLayer({ id: "links-casing", type: "line", source: "links", layout: { "line-cap": "round" }, paint: { "line-color": ink.casing, "line-width": ["+", ["get", "width"], 3], "line-opacity": 0.75 } }, "stations");
      m.addLayer({ id: "links-solid", type: "line", source: "links", filter: ["==", ["get", "dashed"], 0], layout: { "line-cap": "round" }, paint: linkPaint(false) }, "stations");
      m.addLayer({ id: "links-dashed", type: "line", source: "links", filter: ["==", ["get", "dashed"], 1], layout: { "line-cap": "round" }, paint: linkPaint(true) }, "stations");

      const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: "map-tip", offset: 10 });
      m.on("mouseenter", "stations", (e) => {
        const p = e.features[0].properties;
        const age = fmtAge(p.age);
        pop.setLngLat(e.features[0].geometry.coordinates).setHTML(`<b>${esc(p.name)}</b><span>PM2.5 ${Math.round(p.value)} µg/m³${age ? `, ${age}` : ""}</span>`).addTo(m);
      });
      m.on("mouseleave", "stations", () => pop.remove());
      setReady(true);
    });
    m.on("click", (e) => {
      if (cb.current.pickHint && cb.current.onPick) cb.current.onPick({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    });
    map.current = m;
    // The map sheet on phones grows and shrinks; keep the canvas in step with its box.
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(el.current);
    return () => { ro.disconnect(); m.remove(); };
  }, []);

  // The smog surface, rebuilt only when the stations change.
  useEffect(() => {
    if (!ready || !haze?.length) return;
    const m = map.current;
    m.getSource("stations").setData(stationData(haze));
    const field = renderHazeField(haze);
    if (!field) return;
    const src = m.getSource("haze");
    if (src) src.updateImage(field);
    else {
      m.addSource("haze", { type: "image", ...field });
      m.addLayer({
        id: "haze",
        type: "raster",
        source: "haze",
        layout: { visibility: showHaze ? "visible" : "none" },
        paint: {
          "raster-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.6, 11, 0.45, 13, 0.28, 16, 0.16],
          "raster-resampling": "linear",
          "raster-fade-duration": 400,
        },
      }, "play-fill");
    }
  }, [ready, haze]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (ready && map.current.getLayer("haze")) map.current.setLayoutProperty("haze", "visibility", showHaze ? "visible" : "none");
  }, [ready, showHaze]);

  useEffect(() => {
    if (ready) map.current.getSource("links").setData(linkData(links));
  }, [ready, links]);

  useEffect(() => {
    for (const mk of live.current) mk.remove();
    live.current = markers.map((p) => {
      const node = document.createElement("div");
      node.className = "mk";
      node.style.zIndex = String(p.z || 1);
      node.innerHTML = p.html;
      if (p.onClick) {
        node.classList.add("mk--btn");
        node.setAttribute("role", "button");
        node.setAttribute("tabindex", "0");
        node.setAttribute("aria-label", p.title || "");
        node.addEventListener("click", (e) => { e.stopPropagation(); p.onClick(); });
        node.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); p.onClick(); } });
      }
      if (p.onHover) {
        node.addEventListener("mouseenter", () => p.onHover(true));
        node.addEventListener("mouseleave", () => p.onHover(false));
      }
      return new maplibregl.Marker({ element: node, anchor: p.anchor || "center" }).setLngLat([p.lon, p.lat]).addTo(map.current);
    });
  }, [markers]);

  function frame(points, animate = true) {
    const m = map.current;
    if (!points?.length) {
      m.easeTo({ center: NCR.center, zoom: NCR.zoom, duration: animate ? 700 : 0 });
      return;
    }
    if (points.length === 1) {
      m.easeTo({ center: [points[0][1], points[0][0]], zoom: Math.max(m.getZoom(), 12.5), duration: animate ? 700 : 0 });
      return;
    }
    const b = new maplibregl.LngLatBounds();
    for (const [lat, lon] of points) b.extend([lon, lat]);
    const small = m.getContainer().clientWidth < 600;
    const padding = small ? { top: 50, bottom: 70, left: 30, right: 30 } : { top: 80, bottom: 110, left: 60, right: 190 };
    m.fitBounds(b, { padding, maxZoom: 15, duration: animate ? 700 : 0 });
  }

  useEffect(() => {
    if (fit?.length) frame(fit);
  }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    map.current.getCanvas().style.cursor = pickHint ? "crosshair" : "";
  }, [pickHint]);

  return (
    <div className={`airmap ${className}`}>
      <div ref={el} className="airmap__canvas" role="application" aria-label={label} />
      {pickHint && <p className="airmap__hint" role="status">{pickHint}</p>}
      <div className="airmap__tools">
        <button type="button" className="map-btn" aria-pressed={showHaze} onClick={() => setShowHaze((v) => !v)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7h9a2.5 2.5 0 1 0-2.5-2.5M2 11h14a2.5 2.5 0 1 1-2.5 2.5M4 15h6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
          {showHaze ? "Hide smog" : "Show smog"}
        </button>
        <button type="button" className="map-btn" onClick={() => frame(cb.current.fit)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Show all
        </button>
      </div>
      {legend}
    </div>
  );
}

export function HazeLegend({ children }) {
  return (
    <div className="map-legend">
      <div className="map-legend__scale">
        <span className="map-legend__title">PM2.5 now</span>
        <div className="map-legend__ramp" aria-hidden="true">
          <i />
          <span style={{ left: "0%" }}>0</span>
          <span style={{ left: "20%" }}>60</span>
          <span style={{ left: "40%" }}>120</span>
          <span style={{ left: "66.7%" }}>200</span>
          <span style={{ left: "100%" }}>300</span>
        </div>
        <span className="map-legend__st"><i className="key key--station" />Station</span>
      </div>
      {children && <ul className="map-legend__keys">{children}</ul>}
    </div>
  );
}
