import { MOON_PHASES, type MoonDay, type MoonPhase } from "@life/shared";

// Moon phase per calendar day, computed from low-precision solar and lunar
// ecliptic longitudes (Astronomical Almanac series, ~0.3 degrees - about half
// an hour of phase timing). Pure: every instant is a parameter.

const DEG = Math.PI / 180;
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const DAY_MS = 86_400_000;
const norm360 = (x: number) => ((x % 360) + 360) % 360;

// Sun-Moon elongation in degrees [0, 360): 0 = new, 90 = first quarter,
// 180 = full, 270 = last quarter.
export function moonElongation(ms: number): number {
  const d = (ms - J2000_MS) / DAY_MS;
  const t = d / 36525;
  const g = (357.528 + 0.9856003 * d) * DEG;
  const sun = 280.46 + 0.9856474 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g);
  const moon =
    218.32 +
    481267.881 * t +
    6.29 * Math.sin((135.0 + 477198.87 * t) * DEG) -
    1.27 * Math.sin((259.3 - 413335.36 * t) * DEG) +
    0.66 * Math.sin((235.7 + 890534.22 * t) * DEG) +
    0.21 * Math.sin((269.9 + 954397.74 * t) * DEG) -
    0.19 * Math.sin((357.5 + 35999.05 * t) * DEG) -
    0.11 * Math.sin((186.5 + 966404.03 * t) * DEG);
  return norm360(moon - sun);
}

const LABELS: Record<MoonPhase, string> = {
  new: "New moon",
  "waxing-crescent": "Waxing crescent",
  "first-quarter": "First quarter",
  "waxing-gibbous": "Waxing gibbous",
  full: "Full moon",
  "waning-gibbous": "Waning gibbous",
  "last-quarter": "Last quarter",
  "waning-crescent": "Waning crescent",
};

// The phase for the day spanning [startMs, endMs). A principal phase (new /
// quarters / full) is an instant, so it names the one day that contains it -
// the calendar convention; every other day takes the intermediate phase.
// Elongation and illumination are sampled at the day's midpoint.
export function moonPhaseForDay(startMs: number, endMs: number): Omit<MoonDay, "date"> {
  const quadrant = (ms: number) => Math.floor(moonElongation(ms) / 90);
  const q0 = quadrant(startMs);
  const q1 = quadrant(endMs);
  const elongation = moonElongation((startMs + endMs) / 2);
  const phase =
    q0 !== q1 ? MOON_PHASES[q1 * 2]! : MOON_PHASES[Math.floor(elongation / 90) * 2 + 1]!;
  return {
    phase,
    label: LABELS[phase],
    principal: q0 !== q1,
    elongation: Math.round(elongation * 10) / 10,
    illumination: Math.round(((1 - Math.cos(elongation * DEG)) / 2) * 100) / 100,
  };
}

// One entry per date in [from..to] (YYYY-MM-DD, inclusive). Day bounds are
// the process's local midnights, so a phase lands on the wall-calendar day it
// happens on.
export function buildMoonDays(from: string, to: string): { days: MoonDay[] } {
  const [y, m, d] = from.split("-").map(Number) as [number, number, number];
  const days: MoonDay[] = [];
  for (let i = 0; i < 400; i++) {
    const start = new Date(y, m - 1, d + i);
    const date = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
    if (date > to) break;
    const end = new Date(y, m - 1, d + i + 1);
    days.push({ date, ...moonPhaseForDay(start.getTime(), end.getTime()) });
  }
  return { days };
}
