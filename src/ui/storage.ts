import { DEFAULT_SETTINGS, MAX_NAME_LENGTH, parseSettings, type Settings } from "../shared/rules";

/* Storage can be blocked or full. The game must work without it. */
function read(storage: () => Storage, key: string): unknown {
  try {
    return JSON.parse(storage().getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function write(storage: () => Storage, key: string, value: unknown): void {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, JSON.stringify(value));
  } catch {
    // Not remembered, nothing else to do.
  }
}
const local = () => localStorage;
const session = () => sessionStorage;

export const cleanName = (name: string): string => name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH).trim();

export function loadNickname(): string {
  const name = read(local, "wg:name");
  return typeof name === "string" ? cleanName(name) : "";
}
export const saveNickname = (name: string): void => write(local, "wg:name", cleanName(name));

export const SOUND_LEVELS = ["all", "effects", "off"] as const;
export type SoundLevel = (typeof SOUND_LEVELS)[number];
export function loadSound(): SoundLevel {
  const saved = read(local, "wg:sound");
  return SOUND_LEVELS.find((level) => level === saved) ?? "all";
}
export const saveSound = (level: SoundLevel): void => write(local, "wg:sound", level);

export const loadSoloSettings = (): Settings => parseSettings(read(local, "wg:solo")) ?? DEFAULT_SETTINGS;
export const saveSoloSettings = (settings: Settings): void => write(local, "wg:solo", settings);

const bestKey = ({ mode, continents, rounds, seconds }: Settings) =>
  `wg:best:${mode}:${[...continents].sort().join("+")}:${rounds}${seconds ? `:${seconds}s` : ""}`;

export function loadBest(settings: Settings): number | null {
  const best = read(local, bestKey(settings));
  return typeof best === "number" ? best : null;
}
/** Keeps the higher of the old and the new score. */
export function saveBest(settings: Settings, score: number): void {
  write(local, bestKey(settings), Math.max(score, loadBest(settings) ?? 0));
}

/** This tab's seat in a room. Session storage, so two tabs are two players. */
export interface Seat {
  token: string;
  name: string;
}
export function loadSeat(code: string): Seat | null {
  const seat = read(session, `wg:room:${code}`) as Partial<Seat> | null;
  return typeof seat?.token === "string" && typeof seat.name === "string" ? { token: seat.token, name: seat.name } : null;
}
/** getRandomValues also works on plain http, unlike randomUUID. */
const newToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

export function takeSeat(code: string, name: string): Seat {
  const seat = { token: loadSeat(code)?.token ?? newToken(), name };
  write(session, `wg:room:${code}`, seat);
  return seat;
}
export const dropSeat = (code: string): void => write(session, `wg:room:${code}`, null);
