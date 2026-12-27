import { countryName } from "../../shared/countries";
import { CheckIcon } from "../icons";
import type { LetterList } from "./GameScreen";

/** Letters mode: online the countries taken so far, newest first; after the round all of them. */
export function LetterAnswers({ list, found }: { list: LetterList; found: readonly string[] }) {
  const { letter, answers, claims, you } = list;
  const ids = answers ?? claims?.map((c) => c.countryId).reverse() ?? [];
  if (ids.length === 0) return null;
  return (
    <ul
      className="letter-answers" tabIndex={0}
      aria-label={answers ? `All countries with ${letter}` : `Countries with ${letter} taken so far`}
    >
      {ids.map((id) => {
        const claim = claims?.find((c) => c.countryId === id);
        if (claim) {
          return (
            <li key={id} className="is-claimed" style={{ background: `var(--player-${claim.color})` }}>
              {countryName(id)}<span className="claim-name">{claim.playerId === you ? "You" : claim.name}</span>
            </li>
          );
        }
        const mine = found.includes(id);
        return (
          <li key={id} className={mine ? "is-found" : ""}>
            {mine && <CheckIcon size={14} />}{countryName(id)}
            <span className="sr-only">{mine ? ", found" : ", missed"}</span>
          </li>
        );
      })}
    </ul>
  );
}
