// Game clock. FIBA games have four 10-minute quarters; the NBA G League plays 12-minute quarters.
// Overtime is 5 minutes everywhere. Set once per build (scripts/build.mjs, from the league's config) before any game is read.
export const CLOCK = { q: 600, otFree: false }; // otFree: overtime has no fixed length (G League: first to 7 points)
const listeners = [];
/** Run fn now and again whenever the quarter length changes (for tables built from it). */
export const onClock = (fn) => { listeners.push(fn); fn(); };
export const setOvertimeUntimed = (v) => { CLOCK.otFree = !!v; };
export const setQuarterMinutes = (m) => { const q = Math.round((Number(m) || 10) * 60); if (q === CLOCK.q) return; CLOCK.q = q; listeners.forEach((fn) => fn()); };
export const periodLen = (p) => (p <= 4 ? CLOCK.q : 300);
export const periodStart = (p) => (p <= 4 ? (p - 1) * CLOCK.q : 4 * CLOCK.q + (p - 5) * 300);
/** Seconds of regulation (2400 FIBA, 2880 NBA). */
export const regEnd = () => 4 * CLOCK.q;
/** Team minutes in regulation: five players × four quarters (200 FIBA, 240 NBA). */
export const teamMin = () => CLOCK.q / 3;
