import { useEffect, useState } from "react";
import { ClockIcon } from "../icons";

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

export function Countdown({ endsAt, now, max }: { endsAt: number; now: () => number; max: number }) {
  const seconds = Math.min(max, useSecondsLeft(endsAt, now));
  return (
    <div className={`hud-timer ${seconds <= 5 ? "is-low" : ""}`} role="timer" aria-label={`${seconds} seconds left`}>
      <ClockIcon size={20} />
      <span aria-hidden="true">{seconds}</span>
      <span className="sr-only" aria-live="polite">{seconds <= 10 && seconds > 0 ? "10 seconds left" : ""}</span>
    </div>
  );
}
