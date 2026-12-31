import { useEffect, useRef } from "react";
import type { ClaimView } from "../../shared/protocol";
import type { Feedback } from "../game/feedback";
import { play, startMusic } from "./sound";

export interface GameMoment {
  roundKey: number;
  suddenDeath: boolean;
  feedback: Feedback | null;
  /** The answer is on the screen. */
  ended: boolean;
  /** Null when only watching. */
  points: number | null;
  claims?: readonly ClaimView[];
  you?: string;
  /** Online: how many other players have finished this round. */
  rivalsDone?: number;
}

/** Turns what changed on the game screen into sounds. */
export function useGameSounds(now: GameMoment): void {
  const last = useRef<GameMoment | null>(null);
  const streak = useRef(0);

  useEffect(() => startMusic(), []);

  useEffect(() => {
    const before = last.current;
    last.current = now;
    const newRound = before?.roundKey !== now.roundKey;
    if (newRound) play(now.suddenDeath ? "sudden" : "round");
    if (!before) return;

    const justEnded = now.ended && (newRound || !before.ended);
    const missed = justEnded && now.points === 0;
    const { feedback } = now;
    if (feedback && feedback.seq !== before.feedback?.seq) {
      if (feedback.result === "correct") play("correct", streak.current++);
      else if (feedback.result === "wrong") {
        streak.current = 0;
        if (!missed) play("wrong");
      } else play(feedback.result === "taken" ? "taken" : "hint");
    }

    if (justEnded) {
      if (missed) {
        streak.current = 0;
        play("miss");
      } else if (now.rivalsDone !== undefined || now.claims) play("reveal", undefined, 0.25);
      return;
    }
    if (newRound || now.ended) return;
    const { claims = [] } = now;
    if (claims.slice(before.claims?.length ?? 0).some((c) => c.playerId !== now.you)) play("rival");
    if ((now.rivalsDone ?? 0) > (before.rivalsDone ?? 0)) play("rivalDone");
  });
}
