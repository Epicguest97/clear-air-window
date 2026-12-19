import { useState } from "react";

/** Native share sheet where there is one (phones), else copy to the clipboard. */
export async function shareOrCopy({ title, text, url }) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return "shared";
    } catch (e) {
      if (e.name === "AbortError") return "cancelled";
    }
  }
  const all = url ? `${text}\n${url}` : text;
  try {
    await navigator.clipboard.writeText(all);
    return "copied";
  } catch {
    window.prompt("Copy this", all);
    return "copied";
  }
}

export const whatsappUrl = (text, url) => `https://wa.me/?text=${encodeURIComponent(url ? `${text}\n${url}` : text)}`;

/** Share button state: "Copied" for a moment after copying. */
export function useShare() {
  const [state, setState] = useState(null);
  async function share(payload) {
    const r = await shareOrCopy(payload);
    if (r === "copied") {
      setState("copied");
      setTimeout(() => setState(null), 2500);
    }
  }
  return [state, share];
}

const BAND_WORD = (label) => label.toLowerCase();

/** "Football, 10 of us: best time tomorrow 2–3 PM near Hauz Khas. PM2.5 likely 80–110 (poor). Fine to play." */
export function planShareText({ plan, best, place, band, venue, sensitive }) {
  const a = plan.activity;
  const who = a.key === "errands" ? a.label : `${a.label.replace(" / turf", "")}${plan.people > 1 ? `, ${plan.people} of us` : ""}`;
  const when = best.now ? "right now" : `${best.day.toLowerCase()} ${best.label}`;
  const lead = best.verdict === "avoid" ? "least smoggy time" : "best time";
  const at = venue ? ` at ${venue.name}` : place ? ` near ${place}` : "";
  return [
    `${who}: ${lead} ${when}${at}.`,
    `PM2.5 likely ${Math.round(best.low)}–${Math.round(best.high)} µg/m³ (${BAND_WORD(band.label)}).${sensitive ? " Checked with stricter limits for sensitive people." : ""}`,
    best.advice,
  ].join(" ");
}
