import type { EngineId } from "./types";

/**
 * What the free plans leave room for. Gemini allows 15 requests a minute, which someone who writes with many pauses
 * uses up. So Verso counts, waits a little longer as the minute fills, and leaves the last ones for what is asked for.
 */
const MINUTE = 60_000;
export const GEMINI_FREE = 15;
const KEPT = 2;

const calls = new Map<EngineId, number[]>();
const rests = new Map<EngineId, number>();

const recent = (id: EngineId) => (calls.get(id) ?? []).filter((at) => at > Date.now() - MINUTE);
export const noteCall = (id: EngineId) => void calls.set(id, [...recent(id), Date.now()]);

/** After a refusal: how long to leave an engine alone, in seconds. */
export const rest = (id: EngineId, seconds: number) => void rests.set(id, Date.now() + seconds * 1000);
export const resting = (id: EngineId) => (rests.get(id) ?? 0) > Date.now();

/** No more requests this minute for what nobody asked for by hand. */
export const full = (id: EngineId, paid = false) => id === "gemini" && !paid && recent(id).length >= GEMINI_FREE - KEPT;

/** Room for an extra, such as the other languages. */
export const roomy = (id: EngineId, paid = false) => id !== "gemini" || paid || recent(id).length < GEMINI_FREE / 2;

/** Milliseconds to wait after the last key before asking an engine. */
export function pauseBefore(id: EngineId, paid = false): number {
  // Without a key Google only tolerates a few requests.
  if (id === "google" && !paid) return 750;
  if (id !== "gemini" || paid) return 380;
  const spent = recent(id);
  if (full(id)) return spent[spent.length - (GEMINI_FREE - KEPT)] + MINUTE - Date.now() + 100;
  return spent.length < 6 ? 380 : spent.length < 10 ? 900 : 1600;
}
