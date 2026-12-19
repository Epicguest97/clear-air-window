// A quiet custom basemap on OpenFreeMap vector tiles (OpenMapTiles schema).
// Fog-grey land, muted water and parks, and the places you can actually play
// (pitches, stadiums, tracks) picked out in grass green. The air is drawn on top.

const LIGHT = {
  land: "#E8EBEC",
  residential: "#E2E6E7",
  campus: "#DEE1E9",
  grass: "#D3DCD0",
  wood: "#CBD6C8",
  water: "#B7C9D4",
  pitch: "#B9D3AA",
  pitchLine: "#5C8A50",
  building: "#DCE0E1",
  roadCase: "#C6CDD0",
  road: "#FFFFFF",
  major: "#F7F8F8",
  majorCase: "#AFB8BD",
  rail: "#BCC3C7",
  metro: "#8467B8",
  label: "#5E6B76",
  labelStrong: "#2C3842",
  halo: "#EEF0F1",
  boundary: "#9AA5AC",
  waterLabel: "#5C7A8C",
  metroDot: "#FFFFFF",
};

// Night: ink land, roads a step lighter, labels pale. The smog layer stays the same colours.
const DARK = {
  land: "#121920",
  residential: "#161E26",
  campus: "#18202C",
  grass: "#16241D",
  wood: "#17271F",
  water: "#0D1F2C",
  pitch: "#1B3322",
  pitchLine: "#4C7D46",
  building: "#1B242D",
  roadCase: "#0B1116",
  road: "#27323C",
  major: "#33414D",
  majorCase: "#0A0F13",
  rail: "#36424C",
  metro: "#9B82D0",
  label: "#8794A0",
  labelStrong: "#D3DAE0",
  halo: "#121920",
  boundary: "#4A5862",
  waterLabel: "#6F95AE",
  metroDot: "#121920",
};

const FONT = ["Noto Sans Regular"];
const FONT_BOLD = ["Noto Sans Bold"];

const roadWidth = (base, extra = 0) => ["interpolate", ["exponential", 1.6], ["zoom"], 9, base * 0.4 + extra * 0.5, 13, base * 1.6 + extra, 17, base * 9 + extra];

export function airStyle(theme = "light") {
  const C = theme === "dark" ? DARK : LIGHT;
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      omt: {
        type: "vector",
        url: "https://tiles.openfreemap.org/planet",
        attribution:
          '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
      },
    },
    layers: [
      { id: "land", type: "background", paint: { "background-color": C.land } },
      {
        id: "landuse-residential",
        type: "fill",
        source: "omt",
        "source-layer": "landuse",
        filter: ["in", ["get", "class"], ["literal", ["residential", "suburb", "neighbourhood", "quarter"]]],
        paint: { "fill-color": C.residential },
      },
      {
        id: "landuse-campus",
        type: "fill",
        source: "omt",
        "source-layer": "landuse",
        filter: ["in", ["get", "class"], ["literal", ["school", "university", "college", "kindergarten"]]],
        paint: { "fill-color": C.campus },
      },
      {
        id: "landcover-grass",
        type: "fill",
        source: "omt",
        "source-layer": "landcover",
        filter: ["in", ["get", "class"], ["literal", ["grass", "farmland", "wetland"]]],
        paint: { "fill-color": C.grass, "fill-opacity": 0.8 },
      },
      {
        id: "landcover-wood",
        type: "fill",
        source: "omt",
        "source-layer": "landcover",
        filter: ["==", ["get", "class"], "wood"],
        paint: { "fill-color": C.wood },
      },
      { id: "park", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": C.grass } },
      { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": C.water } },
      {
        id: "waterway",
        type: "line",
        source: "omt",
        "source-layer": "waterway",
        paint: { "line-color": C.water, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 15, 3] },
      },
      // Places to play: the one thing on the basemap that isn't grey.
      {
        id: "play-fill",
        type: "fill",
        source: "omt",
        "source-layer": "landuse",
        minzoom: 11,
        filter: ["in", ["get", "class"], ["literal", ["pitch", "stadium", "track", "playground"]]],
        paint: { "fill-color": C.pitch },
      },
      {
        id: "play-line",
        type: "line",
        source: "omt",
        "source-layer": "landuse",
        minzoom: 13,
        filter: ["in", ["get", "class"], ["literal", ["pitch", "stadium", "track"]]],
        paint: { "line-color": C.pitchLine, "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.6, 17, 1.6], "line-opacity": 0.7 },
      },
      {
        id: "building",
        type: "fill",
        source: "omt",
        "source-layer": "building",
        minzoom: 14,
        paint: { "fill-color": C.building, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 15.5, 1] },
      },
      {
        id: "rail",
        type: "line",
        source: "omt",
        "source-layer": "transportation",
        filter: ["==", ["get", "class"], "rail"],
        paint: { "line-color": C.rail, "line-width": 1, "line-dasharray": [3, 3] },
      },
      {
        id: "road-minor-case",
        type: "line",
        source: "omt",
        "source-layer": "transportation",
        minzoom: 13,
        filter: ["in", ["get", "class"], ["literal", ["minor", "service", "tertiary"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": C.roadCase, "line-width": roadWidth(0.7, 1.2) },
      },
      {
        id: "road-minor",
        type: "line",
        source: "omt",
        "source-layer": "transportation",
        minzoom: 12,
        filter: ["in", ["get", "class"], ["literal", ["minor", "service", "tertiary"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": C.road, "line-width": roadWidth(0.7) },
      },
      {
        id: "road-major-case",
        type: "line",
        source: "omt",
        "source-layer": "transportation",
        filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": C.majorCase, "line-width": roadWidth(1.1, 1.4) },
      },
      {
        id: "road-major",
        type: "line",
        source: "omt",
        "source-layer": "transportation",
        filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": C.major, "line-width": roadWidth(1.1) },
      },
      {
        id: "boundary",
        type: "line",
        source: "omt",
        "source-layer": "boundary",
        filter: ["<=", ["get", "admin_level"], 4],
        paint: { "line-color": C.boundary, "line-width": 1, "line-dasharray": [4, 2, 1, 2] },
      },
      // Delhi Metro: how most students actually get to a venue.
      {
        id: "metro",
        type: "line",
        source: "omt",
        "source-layer": "transportation",
        minzoom: 10,
        filter: ["==", ["get", "class"], "transit"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": C.metro, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 14, 2.6], "line-opacity": 0.75 },
      },
      // Labels come last; the air layers are inserted just below this one.
      {
        id: "road-label",
        type: "symbol",
        source: "omt",
        "source-layer": "transportation_name",
        minzoom: 14,
        layout: { "symbol-placement": "line", "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]], "text-font": FONT, "text-size": 11 },
        paint: { "text-color": C.label, "text-halo-color": C.halo, "text-halo-width": 1.5 },
      },
      {
        id: "play-label",
        type: "symbol",
        source: "omt",
        "source-layer": "poi",
        minzoom: 15,
        filter: ["in", ["get", "class"], ["literal", ["stadium", "pitch", "sports"]]],
        layout: { "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]], "text-font": FONT, "text-size": 11, "text-max-width": 8 },
        paint: { "text-color": C.pitchLine, "text-halo-color": C.halo, "text-halo-width": 1.5 },
      },
      ...["LineString", "Point"].map((g) => ({
        id: `water-label-${g}`,
        type: "symbol",
        source: "omt",
        "source-layer": "water_name",
        minzoom: 10,
        filter: ["==", ["geometry-type"], g],
        layout: { "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]], "text-font": ["Noto Sans Italic"], "text-size": 12, "symbol-placement": g === "LineString" ? "line" : "point" },
        paint: { "text-color": C.waterLabel, "text-halo-color": C.halo, "text-halo-width": 1.5 },
      })),
      {
        id: "metro-station",
        type: "circle",
        source: "omt",
        "source-layer": "poi",
        minzoom: 12.5,
        filter: ["all", ["==", ["get", "class"], "railway"], ["in", ["get", "subclass"], ["literal", ["subway", "station", "halt", "light_rail"]]]],
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 12.5, 2.5, 16, 5], "circle-color": C.metroDot, "circle-stroke-color": C.metro, "circle-stroke-width": 1.8 },
      },
      {
        id: "metro-station-label",
        type: "symbol",
        source: "omt",
        "source-layer": "poi",
        minzoom: 14,
        filter: ["all", ["==", ["get", "class"], "railway"], ["in", ["get", "subclass"], ["literal", ["subway", "station", "halt", "light_rail"]]]],
        layout: { "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]], "text-font": FONT, "text-size": 10.5, "text-offset": [0, 0.9], "text-anchor": "top", "text-max-width": 8 },
        paint: { "text-color": C.metro, "text-halo-color": C.halo, "text-halo-width": 1.5 },
      },
      {
        id: "place-minor",
        type: "symbol",
        source: "omt",
        "source-layer": "place",
        minzoom: 11,
        filter: ["in", ["get", "class"], ["literal", ["suburb", "neighbourhood", "quarter", "village"]]],
        layout: { "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]], "text-font": FONT, "text-size": ["interpolate", ["linear"], ["zoom"], 11, 10, 15, 13], "text-max-width": 7 },
        paint: { "text-color": C.label, "text-halo-color": C.halo, "text-halo-width": 1.6 },
      },
      {
        id: "place-major",
        type: "symbol",
        source: "omt",
        "source-layer": "place",
        filter: ["in", ["get", "class"], ["literal", ["city", "town"]]],
        layout: { "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]], "text-font": FONT_BOLD, "text-size": ["interpolate", ["linear"], ["zoom"], 8, 12, 13, 17] },
        paint: { "text-color": C.labelStrong, "text-halo-color": C.halo, "text-halo-width": 2 },
      },
    ],
  };
}

export const FIRST_LABEL_LAYER = "road-label";

// CPCB AQI bands for PM2.5, tuned to sit together on screen.
export const AQI = [
  [30, "#2E9E5B"],
  [60, "#8DB33A"],
  [90, "#D9B21E"],
  [120, "#E8812A"],
  [250, "#D2442F"],
  [Infinity, "#7E1E33"],
];

export const aqiColorExpr = (prop = "value") => [
  "step", ["get", prop],
  AQI[0][1], 30, AQI[1][1], 60, AQI[2][1], 90, AQI[3][1], 120, AQI[4][1], 250, AQI[5][1],
];
