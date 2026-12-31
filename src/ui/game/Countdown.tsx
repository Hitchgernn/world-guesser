import { useEffect, useState } from "react";
import { ClockIcon } from "../icons";
import { play, setTense } from "../sound/sound";

/** Whole seconds until `endsAt`. `now` returns the time on the same clock as `endsAt`. */
export function useSecondsLeft(endsAt: number, now: () => number): number {
  const read = () => Math.max(0, Math.ceil((endsAt - now()) / 1000));
  const [seconds, setSeconds] = useState(read);
  useEffect(() => {
    setSeconds(read());
    const timer = setInterval(() => setSeconds(read()), 200);
    return () => clearInterval(timer);
  }, [endsAt, now]);
  return seconds;
}

interface Props {
  endsAt: number;
  now: () => number;
  max: number;
  /** Fast music all the time, not only in the last seconds. */
  tense?: boolean;
}

export function Countdown({ endsAt, now, max, tense = false }: Props) {
  const seconds = Math.min(max, useSecondsLeft(endsAt, now));
  const hurry = tense || seconds <= 10;
  useEffect(() => {
    setTense(hurry);
    return () => setTense(false);
  }, [hurry]);
  useEffect(() => {
    if (seconds > 0 && seconds <= 5) play("tick", seconds);
  }, [seconds]);
  return (
    <div className={`hud-timer ${seconds <= 5 ? "is-low" : ""}`} role="timer" aria-label={`${seconds} seconds left`}>
      <ClockIcon size={20} />
      <span aria-hidden="true">{seconds}</span>
      <span className="sr-only" aria-live="polite">{seconds <= 10 && seconds > 0 ? "10 seconds left" : ""}</span>
    </div>
  );
}
