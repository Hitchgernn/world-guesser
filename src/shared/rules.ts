import {
  CONTINENTS, countriesIn, findCountryByName, getCountry, lettersOf, type Continent, type Country,
} from "./countries";

/** "letters": type every country that starts with a given letter. */
export type GameMode = "find" | "name" | "letters";
export type RoundCount = 3 | 5 | 10 | 25 | "all";

export const ROUND_CHOICES: Record<GameMode, readonly RoundCount[]> = {
  find: [10, 25, "all"],
  name: [10, 25, "all"],
  letters: [3, 5, 10, "all"],
};
const DEFAULT_ROUNDS: Record<GameMode, RoundCount> = { find: 10, name: 10, letters: 5 };

export type Seconds = 10 | 15 | 30 | 60 | 90 | 120;
export const TIME_CHOICES: Record<GameMode, readonly Seconds[]> = {
  find: [10, 15, 30, 60],
  name: [10, 15, 30, 60],
  letters: [30, 60, 90, 120],
};
/** Online rounds always have a time limit, or one player could hold up all others. */
export const DEFAULT_SECONDS: Record<GameMode, Seconds> = { find: 30, name: 30, letters: 60 };
const MAX_LETTERS_TIEBREAK_SECONDS = 30;

export interface Settings {
  mode: GameMode;
  continents: Continent[];
  rounds: RoundCount;
  /** Time for each round. When not set: DEFAULT_SECONDS online, no limit alone. */
  seconds?: Seconds;
}

export const DEFAULT_SETTINGS: Settings = { mode: "find", continents: [...CONTINENTS], rounds: 10 };

export const MAX_TRIES = 3;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const MAX_NAME_LENGTH = 16;
export const REVEAL_MS = 5_000;
export const LETTERS_REVEAL_MS = 10_000;
/** The length of an online round. */
export function roundMs({ mode, seconds = DEFAULT_SECONDS[mode] }: Settings, suddenDeath = false): number {
  return 1000 * (mode === "letters" && suddenDeath ? Math.min(seconds, MAX_LETTERS_TIEBREAK_SECONDS) : seconds);
}
export const revealMs = (mode: GameMode): number => (mode === "letters" ? LETTERS_REVEAL_MS : REVEAL_MS);
/** After this many sudden death rounds, the players still tied share the win. */
export const MAX_SUDDEN_DEATH_ROUNDS = 5;

/** Returns clean settings, or null when the input is not valid. */
export function parseSettings(input: unknown): Settings | null {
  if (typeof input !== "object" || input === null) return null;
  const { mode, continents, rounds, seconds } = input as Record<string, unknown>;
  if (mode !== "find" && mode !== "name" && mode !== "letters") return null;
  const count = ROUND_CHOICES[mode].find((r) => r === rounds);
  if (count === undefined) return null;
  const time = TIME_CHOICES[mode].find((s) => s === seconds);
  if (seconds !== undefined && time === undefined) return null;
  if (!Array.isArray(continents)) return null;
  const chosen = CONTINENTS.filter((c) => continents.includes(c));
  return chosen.length > 0 ? { mode, continents: chosen, rounds: count, ...(time && { seconds: time }) } : null;
}

/** Changes the mode, and also the rounds and the time if the new mode does not offer them. */
export function withMode({ seconds, ...settings }: Settings, mode: GameMode): Settings {
  return {
    ...settings,
    mode,
    rounds: ROUND_CHOICES[mode].includes(settings.rounds) ? settings.rounds : DEFAULT_ROUNDS[mode],
    ...(seconds && TIME_CHOICES[mode].includes(seconds) && { seconds }),
  };
}

export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The countries in play that start with this letter. */
export const countriesWith = (letter: string, continents: readonly Continent[]): Country[] =>
  countriesIn(continents).filter((c) => lettersOf(c).includes(letter));

/** A letter with a single country makes a dull round, so those are only used where few letters are left. */
function lettersIn(continents: readonly Continent[]): string[] {
  const counts = new Map<string, number>();
  for (const c of countriesIn(continents)) for (const l of lettersOf(c)) counts.set(l, (counts.get(l) ?? 0) + 1);
  const letters = [...counts.keys()].sort();
  const good = letters.filter((l) => counts.get(l)! >= 2);
  return good.length >= 3 ? good : letters;
}

/** Everything a round can ask: country ids, or letters in the letters mode. */
export const questionsFor = ({ mode, continents }: Pick<Settings, "mode" | "continents">): string[] =>
  mode === "letters" ? lettersIn(continents) : countriesIn(continents).map((c) => c.id);

/** The questions to ask, in order, without repeats. */
export function buildDeck(settings: Settings, random?: () => number): string[] {
  const questions = shuffle(questionsFor(settings), random);
  return settings.rounds === "all" ? questions : questions.slice(0, settings.rounds);
}

/** One player's progress on one question. */
export interface Turn {
  /** Ids of the wrong countries guessed so far. */
  wrong: string[];
  done: boolean;
  /** Found the country, or in the letters mode all of them. */
  correct: boolean;
  points: number;
  /** Letters mode: ids of the countries found so far, one point each. */
  found?: string[];
}

export const newTurn = (): Turn => ({ wrong: [], done: false, correct: false, points: 0 });

/** 3 points on the first try, 2 on the second, 1 on the third. */
export const pointsForTry = (wrongSoFar: number): number => Math.max(0, MAX_TRIES - wrongSoFar);

/**
 * - "correct" / "wrong": the guess counted.
 * - "unknown": not a country name (name mode), or not a country in play. Costs no try.
 * - "repeat": already guessed. Costs no try.
 * - "other-letter" / "other-continent": letters mode, a country that does not count this round.
 * - "taken": letters mode online, another player was first.
 * - "ignored": the turn is already over.
 */
export type GuessResult =
  | "correct" | "wrong" | "unknown" | "repeat" | "other-letter" | "other-continent" | "taken" | "ignored";

/** `value` is a country id in find mode and typed text in the other modes. Does not change `turn`. */
export function applyGuess(
  turn: Turn,
  answerId: string,
  value: string,
  settings: Settings,
): { turn: Turn; result: GuessResult } {
  if (turn.done) return { turn, result: "ignored" };
  if (settings.mode === "letters") return applyLetterGuess(turn, answerId, value, settings.continents);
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

function applyLetterGuess(
  turn: Turn,
  letter: string,
  value: string,
  continents: readonly Continent[],
): { turn: Turn; result: GuessResult } {
  const country = getCountry(findCountryByName(value) ?? "");
  if (!country) return { turn, result: "unknown" };
  if (!lettersOf(country).includes(letter)) return { turn, result: "other-letter" };
  if (!continents.includes(country.continent)) return { turn, result: "other-continent" };
  if (turn.found?.includes(country.id)) return { turn, result: "repeat" };
  const found = [...(turn.found ?? []), country.id];
  const complete = found.length === countriesWith(letter, continents).length;
  return { turn: { ...turn, found, points: found.length, done: complete, correct: complete }, result: "correct" };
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
