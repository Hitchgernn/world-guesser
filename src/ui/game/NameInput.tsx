import { useEffect, useRef, useState, type FormEvent } from "react";
import { NextIcon } from "../icons";
import type { Feedback } from "./feedback";

interface Props {
  /** Changes with every round: empties the input and focuses it again. */
  roundKey: number;
  active: boolean;
  label: string;
  placeholder: string;
  feedback: Feedback | null;
  /** Shown instead of the typed text once the answer is known. */
  answer?: string;
  /** Text shown while the player cannot type. */
  idleText: string;
  /** Returns false if the guess could not be sent. */
  onGuess: (text: string) => boolean;
  /** Enter, after the turn is over. */
  onEnterWhenDone?: () => void;
}

/**
 * The input stays focused between rounds and only ignores typing, because blurring or
 * disabling it would close and reopen the on-screen keyboard every round.
 */
export function NameInput({ roundKey, active, label, placeholder, feedback, answer, idleText, onGuess, onEnterWhenDone }: Props) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  /** Guesses still waiting for their result, oldest first. */
  const sent = useRef<string[]>([]);

  useEffect(() => {
    setText("");
    sent.current = [];
    input.current?.focus({ preventScroll: true });
  }, [roundKey]);
  useEffect(() => {
    // Bring back a misspelled name to correct it, unless the player is already typing the next one.
    const guess = feedback && sent.current.shift();
    if (guess && feedback.result === "unknown") setText((now) => now || guess);
    if (feedback) input.current?.focus({ preventScroll: true });
  }, [feedback]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!active) onEnterWhenDone?.();
    else if (text.trim()) {
      sent.current.push(text);
      if (onGuess(text)) setText("");
      else sent.current.pop();
    }
  }

  return (
    <form className="name-form" onSubmit={submit} autoComplete="off">
      <input
        ref={input} type="text" name="guess" className={`name-input ${!active && (answer?.length ?? 0) > 20 ? "is-long" : ""}`} aria-label={label}
        placeholder={active ? placeholder : idleText} value={active ? text : (answer ?? "")} maxLength={60}
        autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="words" spellCheck={false} enterKeyHint="go"
        data-1p-ignore data-lpignore="true" aria-readonly={!active}
        aria-invalid={active && feedback?.result === "unknown"}
        onChange={(e) => active && setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.repeat) e.preventDefault();
        }}
      />
      {active && (
        <button type="submit" className="name-submit" aria-label="Guess" onMouseDown={(e) => e.preventDefault()}>
          <NextIcon />
        </button>
      )}
    </form>
  );
}
