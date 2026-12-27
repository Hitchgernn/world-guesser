import { countryName, getCountry, lettersOf } from "../../shared/countries";
import type { GameMode, GuessResult } from "../../shared/rules";

/** What came of the player's last guess. `seq` differs for every guess. */
export interface Feedback {
  seq: number;
  result: Exclude<GuessResult, "ignored">;
  /** The country guessed, if it was one. */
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

export function feedbackText(feedback: Feedback, mode: GameMode, claimedBy?: string): string {
  const id = feedback.countryId;
  if (mode === "letters" && id && feedback.result === "correct") return `${countryName(id)}! ${feedback.points} found`;
  switch (feedback.result) {
    case "correct":
      return `Correct! ${plural(feedback.points, "point")}`;
    case "wrong":
      return `That's ${feedback.countryId ? inSentence(feedback.countryId) : "wrong"}. ${triesText(feedback.triesLeft)}`;
    case "repeat":
      return mode === "letters" && id ? `You already have ${inSentence(id)}` : "Already tried. No try used";
    case "taken":
      return `${id ? countryName(id) : "That one"} already taken${claimedBy ? ` by ${claimedBy}` : ""}`;
    case "other-letter":
      return id ? `${countryName(id)} starts with ${lettersOf(getCountry(id)!).join(" or ")}` : "Wrong letter";
    case "other-continent":
      return id ? `${countryName(id)} is in ${getCountry(id)!.continent}, not in this game` : "Not in this game";
    case "unknown":
      if (mode === "letters") return "Not a country name, check the spelling";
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
