import { findCountryByName } from "../../shared/countries";
import { applyGuess, buildDeck, countriesWith, endTurn, MAX_TRIES, newTurn, type Settings, type Turn } from "../../shared/rules";
import type { Feedback } from "../game/feedback";

export interface SoloState {
  settings: Settings;
  deck: string[];
  /** One turn per question asked so far. The last one is the current one. */
  turns: Turn[];
  phase: "playing" | "answer" | "finished";
  feedback: Feedback | null;
}

export type SoloAction = { type: "guess"; value: string } | { type: "skip" } | { type: "next" };

export const startSolo = (settings: Settings, random?: () => number): SoloState => ({
  settings,
  deck: buildDeck(settings, random),
  turns: [newTurn()],
  phase: "playing",
  feedback: null,
});

export const currentTurn = (state: SoloState): Turn => state.turns.at(-1)!;
/** A country id, or a letter in the letters mode. */
export const currentQuestion = (state: SoloState): string => state.deck[state.turns.length - 1]!;

export function soloReducer(state: SoloState, action: SoloAction): SoloState {
  if (action.type === "next") {
    if (state.phase !== "answer") return state;
    return state.turns.length < state.deck.length
      ? { ...state, turns: [...state.turns, newTurn()], phase: "playing", feedback: null }
      : { ...state, phase: "finished" };
  }
  if (state.phase !== "playing") return state;

  const before = currentTurn(state);
  let turn = before;
  let feedback = state.feedback;
  if (action.type === "skip") {
    turn = endTurn(before);
    feedback = null;
  } else {
    const guess = applyGuess(before, currentQuestion(state), action.value, state.settings);
    if (guess.result === "ignored") return state;
    turn = guess.turn;
    feedback = {
      seq: (state.feedback?.seq ?? 0) + 1,
      result: guess.result,
      countryId: state.settings.mode === "find" ? action.value : findCountryByName(action.value),
      triesLeft: MAX_TRIES - turn.wrong.length,
      points: turn.points,
    };
  }
  return { ...state, turns: [...state.turns.slice(0, -1), turn], phase: turn.done ? "answer" : "playing", feedback };
}

export interface SoloSummary {
  score: number;
  max: number;
  firstTry: number;
  missed: string[];
}

export function summarize({ turns, deck, settings }: SoloState): SoloSummary {
  if (settings.mode === "letters") {
    const answers = deck.map((letter) => countriesWith(letter, settings.continents).map((c) => c.id));
    const found = new Set(turns.flatMap((turn) => turn.found ?? []));
    return {
      score: turns.reduce((sum, turn) => sum + turn.points, 0),
      max: answers.flat().length,
      firstTry: 0,
      missed: [...new Set(answers.flat())].filter((id) => !found.has(id)),
    };
  }
  return {
    score: turns.reduce((sum, turn) => sum + turn.points, 0),
    max: deck.length * MAX_TRIES,
    firstTry: turns.filter((turn) => turn.correct && turn.wrong.length === 0).length,
    missed: deck.filter((_, i) => turns[i]?.done && !turns[i].correct),
  };
}
