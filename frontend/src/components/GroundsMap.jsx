import { useMemo } from "react";
import AirMap, { HazeLegend, esc } from "../map/AirMap.jsx";

// Grounds over the haze. Selecting a ground draws a line to each station behind its
// estimate: thicker for more weight, dashed when that station's reading is old.
export default function GroundsMap({ region, stations, grounds, selected, onSelect, addMode, onPick, pending }) {
  const sel = grounds.find((g) => g.id === selected);

  const markers = useMemo(() => {
    const out = grounds.map((g) => {
      const isSel = g.id === selected;
      return {
        key: g.id, lat: g.lat, lon: g.lon, z: isSel ? 40 : 10, title: g.name,
        onClick: () => onSelect(isSel ? null : g.id),
        html: `<span class="pin-ground pin-ground--${g.estimate.confidence} ${isSel ? "is-sel" : ""}"><i></i><b>${esc(g.name)}</b></span>`,
      };
    });
    if (pending) out.push({ key: "pending", lat: pending.lat, lon: pending.lon, z: 60, html: `<span class="pin-pending"></span>` });
    return out;
  }, [grounds, selected, pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const links = useMemo(() => {
    if (!sel) return [];
    return sel.estimate.contributors
      .filter((c) => c.weight_share >= 0.03)
      .map((c) => {
        const st = stations.find((s) => s.id === c.station_id);
        return st && { from: [sel.lat, sel.lon], to: [st.lat, st.lon], kind: "station", width: 1.5 + c.weight_share * 8, opacity: 0.45 + c.weight_share * 0.5, dashed: c.age_min > 240 };
      })
      .filter(Boolean);
  }, [sel, stations]);

  const fit = sel
    ? [[sel.lat, sel.lon], ...links.map((l) => l.to)]
    : grounds.length ? grounds.map((g) => [g.lat, g.lon]) : [[region.center[0], region.center[1]]];

  return (
    <AirMap
      haze={stations}
      markers={markers}
      links={links}
      fit={fit}
      fitKey={`${region.id}|${selected || ""}|${grounds.length}`}
      focus={{ lat: region.center[0], lon: region.center[1] }}
      pickHint={addMode ? "Tap where the ground is" : null}
      onPick={onPick}
      label="Map of grounds and air-quality stations"
      legend={
        <HazeLegend>
          <li><i className="key key--ground" />Ground</li>
          <li>Faded stations reported over 2 h ago</li>
          {sel && <li><i className="key key--line" />Stations behind the selected estimate</li>}
        </HazeLegend>
      }
    />
  );
}
