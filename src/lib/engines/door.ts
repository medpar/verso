import { EngineError, type EngineId } from "./types";

/**
 * A server with keys of its own, for whoever has none in this place: the private copy of Verso. The web page and the
 * Raycast extension each say how they reach it.
 */
export type Door = {
  has(id: EngineId): boolean;
  address(id: EngineId): string;
  headers?(): Record<string, string>;
  /** The server no longer knows who is asking. */
  closed(): void;
};

let door: Door | undefined;
export const setDoor = (next: Door) => void (door = next);
export const served = (id: EngineId) => !!door?.has(id);
export const doorClosed = () => door?.closed();

/** Where a request goes: straight to the engine with the person's own key, or to the server that has one. */
export function through(id: EngineId, key: string, url: string, headers: Record<string, string>) {
  if (key) return { url, headers };
  if (!door || !served(id)) throw new EngineError("This engine needs a key. Set it up in settings.", "key");
  return { url: door.address(id), headers: door.headers?.() ?? {} };
}
