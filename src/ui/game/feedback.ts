import { countryName } from "../../shared/countries";
import type { GameMode } from "../../shared/rules";

/** What came of the player's last guess. `seq` differs for every guess. */
export interface Feedback {
  seq: number;
  result: "correct" | "wrong" | "unknown" | "repeat";
  /** The country guessed, when it was wrong. */
  countryId?: string;
  triesLeft: number;
  points: number;
}

const NEEDS_THE =
  /^(United |Central African|Dominican Republic|Republic of|Netherlands|Philippines|Bahamas|Maldives|Comoros|Seychelles|.* Islands$)/;
/** The name as used in a sentence: "That's the United States." */
export const inSentence = (id: string): string => {
  const name = countryName(id);
  return NEEDS_THE.test(name) ? `the ${name}` : name;
};

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
export const triesText = (n: number): string => (n === 1 ? "1 try left" : `${n || "No"} tries left`);

export function feedbackText(feedback: Feedback, mode: GameMode): string {
  switch (feedback.result) {
    case "correct":
      return `Correct! ${plural(feedback.points, "point")}`;
    case "wrong":
      return `That's ${feedback.countryId ? inSentence(feedback.countryId) : "wrong"}. ${triesText(feedback.triesLeft)}`;
    case "repeat":
      return "Already tried. No try used";
    case "unknown":
      return mode === "name"
        ? "Not a country name, check the spelling. No try used"
        : "That country is not in this game. No try used";
  }
}

/** Shown when the turn ended without the right answer. */
export function answerText(answerId: string, mode: GameMode, last: Feedback | null): string {
  const guessed = last?.result === "wrong" && last.countryId ? `That's ${inSentence(last.countryId)}. ` : "";
  return guessed + (mode === "name" ? `This is ${inSentence(answerId)}` : `Here is ${inSentence(answerId)}`);
}
