// racers.js — the eight Embercup drivers and the item table.
// Every name, colour and item here is original to this game.

export const RACERS = [
  { name: "YOU",    driver: "Nova",   body: "#e63946", accent: "#ffd166", helmet: "#fff3d6", skill: 1.00 },
  { name: "BRUNO",  driver: "Bruno",  body: "#2a9d8f", accent: "#e9f5db", helmet: "#f4a261", skill: 0.985 },
  { name: "PIPPA",  driver: "Pippa",  body: "#f4a261", accent: "#264653", helmet: "#e76f51", skill: 0.978 },
  { name: "KOBALT", driver: "Kobalt", body: "#4361ee", accent: "#caf0f8", helmet: "#ffd60a", skill: 0.972 },
  { name: "MISO",   driver: "Miso",   body: "#ef476f", accent: "#fff0f3", helmet: "#06d6a0", skill: 0.965 },
  { name: "FERN",   driver: "Fern",   body: "#57a773", accent: "#f1fa8c", helmet: "#ffffff", skill: 0.958 },
  { name: "ORLO",   driver: "Orlo",   body: "#7b5ea7", accent: "#ffd6ff", helmet: "#90e0ef", skill: 0.95 },
  { name: "TILDA",  driver: "Tilda",  body: "#e9c46a", accent: "#9d0208", helmet: "#4361ee", skill: 0.943 },
];

export const ITEMS = {
  turbo:  { label: "TURBO",  icon: "»", color: "#ff8500", blurb: "a burst of flame speed" },
  shield: { label: "SHIELD", icon: "◉", color: "#48cae4", blurb: "a bubble that eats one hit" },
  slick:  { label: "SLICK",  icon: "●", color: "#5a4a7a", blurb: "drop oil for whoever follows" },
  spark:  { label: "SPARK",  icon: "⚡", color: "#ffd60a", blurb: "a homing jolt for the kart ahead" },
};

// Trailing racers draw stronger items — the classic kart catch-up bargain.
export function rollItem(place, rnd) {
  const r = rnd();
  if (place <= 2) return r < 0.42 ? "slick" : r < 0.72 ? "shield" : r < 0.9 ? "turbo" : "spark";
  if (place <= 5) return r < 0.38 ? "turbo" : r < 0.62 ? "spark" : r < 0.82 ? "shield" : "slick";
  return r < 0.46 ? "turbo" : r < 0.78 ? "spark" : r < 0.92 ? "shield" : "slick";
}

export function formatTime(seconds) {
  if (!isFinite(seconds) || seconds == null) return "--:--.-";
  const m = Math.floor(seconds / 60), s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}
export function ordinal(n) { return n + (["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) ? 0 : Math.min(n % 10, 4)] || "th"); }
