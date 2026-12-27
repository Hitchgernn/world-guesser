import { CONTINENTS, countriesIn, findCountryByName, type Continent } from "./countries";

export type GameMode = "find" | "name";
export type RoundCount = 10 | 25 | "all";

export interface Settings {
  mode: GameMode;
  continents: Continent[];
  rounds: RoundCount;
}

export const DEFAULT_SETTINGS: Settings = { mode: "find", continents: [...CONTINENTS], rounds: 10 };

export const MAX_TRIES = 3;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const MAX_NAME_LENGTH = 16;
export const ROUND_MS = 30_000;
export const REVEAL_MS = 5_000;
/** After this many sudden death rounds, the players still tied share the win. */
export const MAX_SUDDEN_DEATH_ROUNDS = 5;

/** Returns clean settings, or null when the input is not valid. */
export function parseSettings(input: unknown): Settings | null {
  if (typeof input !== "object" || input === null) return null;
  const { mode, continents, rounds } = input as Record<string, unknown>;
  if (mode !== "find" && mode !== "name") return null;
  if (rounds !== 10 && rounds !== 25 && rounds !== "all") return null;
  if (!Array.isArray(continents)) return null;
  const chosen = CONTINENTS.filter((c) => continents.includes(c));
  return chosen.length > 0 ? { mode, continents: chosen, rounds } : null;
}

export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The country ids to ask, in order, without repeats. */
export function buildDeck(settings: Settings, random?: () => number): string[] {
  const ids = shuffle(countriesIn(settings.continents).map((c) => c.id), random);
  return settings.rounds === "all" ? ids : ids.slice(0, settings.rounds);
}

/** One player's progress on one country. */
export interface Turn {
  /** Ids of the wrong countries guessed so far. */
  wrong: string[];
  done: boolean;
  correct: boolean;
  points: number;
}

export const newTurn = (): Turn => ({ wrong: [], done: false, correct: false, points: 0 });

/** 3 points on the first try, 2 on the second, 1 on the third. */
export const pointsForTry = (wrongSoFar: number): number => Math.max(0, MAX_TRIES - wrongSoFar);

/**
 * - "correct" / "wrong": the guess counted.
 * - "unknown": not a country name (name mode), or not a country in play. Costs no try.
 * - "repeat": already guessed. Costs no try.
 * - "ignored": the turn is already over.
 */
export type GuessResult = "correct" | "wrong" | "unknown" | "repeat" | "ignored";

/** `value` is a country id in find mode and typed text in name mode. Does not change `turn`. */
export function applyGuess(
  turn: Turn,
  answerId: string,
  value: string,
  settings: Settings,
): { turn: Turn; result: GuessResult } {
  if (turn.done) return { turn, result: "ignored" };
  const guessId =
    settings.mode === "name"
      ? findCountryByName(value)
      : countriesIn(settings.continents).find((c) => c.id === value)?.id;
  if (!guessId) return { turn, result: "unknown" };
  if (guessId === answerId) {
    const points = pointsForTry(turn.wrong.length);
    return { turn: { ...turn, done: true, correct: true, points }, result: "correct" };
  }
  if (turn.wrong.includes(guessId)) return { turn, result: "repeat" };
  const wrong = [...turn.wrong, guessId];
  return { turn: { ...turn, wrong, done: wrong.length >= MAX_TRIES }, result: "wrong" };
}

/** Skip, or running out of time: the turn ends with no points. */
export const endTurn = (turn: Turn): Turn => (turn.done ? turn : { ...turn, done: true });

/** The ids that share the highest score. */
export function leaders(scores: Readonly<Record<string, number>>): string[] {
  const top = Math.max(...Object.values(scores));
  return Object.keys(scores).filter((id) => scores[id] === top);
}

/** Highest score first; equal scores share a rank (1, 1, 3). */
export function rankPlayers<T extends { score: number }>(players: readonly T[]): (T & { rank: number })[] {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return sorted.map((p) => ({ ...p, rank: sorted.findIndex((q) => q.score === p.score) + 1 }));
}
