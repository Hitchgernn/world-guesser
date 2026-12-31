import { memo, useEffect, useMemo, useRef, type ReactNode } from "react";
import WorldMap from "../../map/WorldMap";
import { countryName, type Continent } from "../../shared/countries";
import type { MapMark } from "../../shared/map";
import type { ClaimView } from "../../shared/protocol";
import { MAX_TRIES, pointsForTry, type GameMode } from "../../shared/rules";
import { CheckIcon, CloseIcon } from "../icons";
import { SoundButton } from "../sound/SoundButton";
import { useGameSounds } from "../sound/useGameSounds";
import { answerText, feedbackText, triesText, type Feedback } from "./feedback";
import { LetterAnswers } from "./LetterAnswers";
import { NameInput } from "./NameInput";
import { useVisibleArea } from "./useVisibleArea";

const Map = memo(WorldMap);

export const SKIP_GUARD_MS = 400;

/** Keeps the same object while its content is the same, so the map is not drawn again. */
function useStable<T>(value: T): T {
  const key = JSON.stringify(value) ?? "";
  return useMemo(() => value, [key]);
}

export interface GameTurn {
  wrong: readonly string[];
  done: boolean;
  correct: boolean;
  points: number;
  found?: readonly string[];
}

/** The letters mode: a letter, and all its countries once they are no longer secret. */
export interface LetterList {
  letter: string;
  total: number;
  answers?: readonly string[];
  /** Online: who was first to name which country, oldest first. Not set when playing alone. */
  claims?: readonly ClaimView[];
  /** This player's id in `claims`. */
  you?: string;
}

export interface GameScreenProps {
  mode: GameMode;
  continents: readonly Continent[];
  /** Counts up, so a new round is recognized even if it asks the same thing. */
  roundKey: number;
  /** "Round 3/10" */
  roundLabel: string;
  /** The name to find in find mode. */
  promptName?: string;
  /** The country to name in name mode. */
  promptId?: string;
  /** Letters mode only. */
  list?: LetterList;
  /** Null when only watching. */
  turn: GameTurn | null;
  /** The answer, once it is no longer secret for everybody. */
  answerId?: string;
  /** Find mode: the country the player found, when the others are still looking. */
  foundId?: string;
  score: number;
  feedback: Feedback | null;
  /** False while guesses cannot be sent. */
  canGuess?: boolean;
  onPick: (countryId: string) => void;
  onGuessName: (text: string) => void;
  onSkip: () => void;
  onLeave: () => void;
  onMapReady?: () => void;
  /** Takes the place of Skip when the turn is over. */
  action?: { label: string; onClick: () => void };
  /** Text in the place of Skip when there is nothing to press. */
  waitingText?: ReactNode;
  timer?: ReactNode;
  suddenDeath?: boolean;
  /** Online: how many other players have finished this round. */
  rivalsDone?: number;
  /** A line under the bar: sudden death, player chips. */
  extra?: ReactNode;
  /** Shown above the feedback, over the map. */
  banner?: ReactNode;
  children?: ReactNode;
}

export function GameScreen(props: GameScreenProps) {
  const { mode, turn, list, answerId, foundId, promptId, promptName, feedback, action, canGuess = true } = props;
  const area = useVisibleArea();
  const active = !!turn && !turn.done && !answerId && !list?.answers;
  const correct = !!turn?.correct;
  const found = turn?.found ?? [];
  const known = answerId ?? (correct ? (promptId ?? foundId) : undefined);
  const triesLeft = MAX_TRIES - (turn?.wrong.length ?? 0);
  const worth = turn ? (turn.done ? turn.points : pointsForTry(turn.wrong.length)) : 0;

  useGameSounds({
    roundKey: props.roundKey, suddenDeath: !!props.suddenDeath, feedback, ended: !!answerId || !!list?.answers,
    points: turn && turn.points, claims: list?.claims, you: list?.you, rivalsDone: props.rivalsDone,
  });

  const marks: Record<string, MapMark> = {};
  if (promptId) marks[promptId] = "highlight";
  for (const id of turn?.wrong ?? []) marks[id] = "wrong";
  for (const id of list?.answers ?? []) marks[id] = "missed";
  for (const id of found) marks[id] = "correct";
  const claims = list?.claims;
  const owners = claims && Object.fromEntries(claims.map((c) => [c.countryId, `var(--player-${c.color})`]));
  for (const c of claims ?? []) marks[c.countryId] = "correct";
  const progress = !list ? "" : claims ? `${claims.length} of ${list.total}` : `${found.length} of ${list.total}`;
  if (known) marks[known] = correct || (!turn && !!answerId) ? "correct" : "missed";

  // Skip and Next share a button: a double click on Next must not skip the new country.
  const roundStart = useRef(0);
  useEffect(() => {
    roundStart.current = performance.now();
  }, [props.roundKey]);
  const skip = () => {
    if (performance.now() - roundStart.current > SKIP_GUARD_MS) props.onSkip();
  };

  let kicker = "Watching";
  if (list) kicker = active ? `Countries with ${list.letter}` : "";
  else if (active) kicker = mode === "find" ? "Find" : "Name this country";
  else if (correct) kicker = mode === "find" ? "You found it" : "You got it";
  else if (answerId) kicker = "The answer";
  else if (turn) kicker = "No points this time";
  const outcome = active || !turn || (list && found.length > 0 && !correct) ? "" : correct ? "is-correct" : "is-missed";

  let message = "";
  let tone = "";
  if (answerId && !correct) {
    message = answerText(answerId, mode, turn ? feedback : null);
    tone = "answer";
  } else if (list?.answers && turn) {
    message = correct ? `All ${list.total} found!` : claims ? `You got ${found.length} of ${list.total}` : `${progress} found`;
    tone = correct ? "correct" : "summary";
  } else if (feedback) {
    message = feedbackText(feedback, mode, claims?.find((c) => c.countryId === feedback.countryId)?.name);
    tone = feedback.result;
  }

  return (
    <div className="stage" ref={area}>
      <div className="stage-inner" data-mode={mode} inert={!!props.children}>
        <header className={`hud ${outcome}`}>
          <h1 className="sr-only" tabIndex={-1}>{list ? "List the countries" : mode === "find" ? "Find the country" : "Name the country"}</h1>
          <button type="button" className="hud-leave" aria-label="Leave game" title="Leave game" onClick={props.onLeave}>
            <CloseIcon size={22} />
          </button>
          <p className="hud-round">
            {/^Round /.test(props.roundLabel) && <span>Round </span>}{props.roundLabel.replace(/^Round /, "")}
          </p>
          <div className="hud-tries">
            {list && (turn || claims) ? (
              <span className="hud-worth">{progress}<span className="unit"> {claims ? "taken" : "found"}</span></span>
            ) : turn ? (
              <>
                <span className="dots" aria-hidden="true">
                  {Array.from({ length: MAX_TRIES }, (_, i) => <i key={i} className={i < triesLeft ? "" : "used"} />)}
                </span>
                <span className="sr-only">{triesText(triesLeft)}, </span>
                <span className="hud-worth">
                  {active && <span className="wide">Worth </span>}{worth}
                  <span className="unit">{worth === 1 ? " point" : " points"}</span>
                </span>
              </>
            ) : (
              <span className="hud-worth">Not playing</span>
            )}
          </div>
          {props.timer}
          <p className="hud-score"><span>Score</span> <strong>{props.score}</strong></p>
          <div className="hud-prompt">
            <p className="hud-kicker">{correct && <CheckIcon size={16} />}{kicker}</p>
            {mode === "find" ? (
              <p className={`hud-name ${(promptName ?? "").length > 18 ? "is-long" : ""}`} data-testid="prompt">{promptName}</p>
            ) : (
              <div className={list ? "letter-prompt" : undefined}>
                {list && <strong className="hud-letter" data-testid="letter">{list.letter}</strong>}
                <NameInput
                  label={list ? `Country that starts with ${list.letter}` : "Name of the highlighted country"}
                  placeholder={list ? `Starts with ${list.letter}` : "Type its name"}
                roundKey={props.roundKey} active={active} feedback={feedback} onGuess={(t) => {
                  if (canGuess) props.onGuessName(t);
                  return canGuess;
                }}
                answer={known && countryName(known)} idleText={!turn ? "You are watching" : list ? (claims ? `You got ${found.length}` : `${progress} found`) : "Answer comes soon"}
                onEnterWhenDone={action?.onClick}
                />
              </div>
            )}
          </div>
          <div className="hud-action">
            {active || action ? (
              // One button for both, so that it keeps the focus.
              <button
                type="button" className={`btn ${action ? "btn-primary" : ""}`} disabled={!action && !canGuess}
                onMouseDown={(e) => mode !== "find" && e.preventDefault()} onClick={action?.onClick ?? skip}
                onKeyDown={(e) => e.repeat && e.preventDefault()}
              >
                {action?.label ?? (list ? "Done" : "Skip")}
              </button>
            ) : (
              <p className="hud-waiting">{props.waitingText}</p>
            )}
          </div>
        </header>
        {props.extra}
        <main className="stage-map" aria-label="Map">
          <Map
            continents={useStable(props.continents)} marks={useStable(marks)} owners={useStable(owners)}
            onPick={active && mode === "find" && canGuess ? props.onPick : undefined}
            focusId={mode === "name" ? promptId : answerId} showNames={!!answerId || !!list?.answers} onReady={props.onMapReady}
          />
          <SoundButton />
          <div className="toasts">
            {props.banner}
            <div aria-live="polite" role="status">
              {message && (
                <p key={`${props.roundKey}-${feedback?.seq}-${tone}`} className={`toast toast-${tone}`}>
                  {tone === "correct" && <CheckIcon size={20} />}{message}
                </p>
              )}
            </div>
          </div>
          {list && <LetterAnswers list={list} found={found} />}
        </main>
      </div>
      {props.children}
    </div>
  );
}
