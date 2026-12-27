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
  onGuess: (text: string) => void;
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

  useEffect(() => {
    setText("");
    input.current?.focus({ preventScroll: true });
  }, [roundKey]);
  useEffect(() => {
    // Keep a misspelled name, so it can be corrected.
    if (feedback && feedback.result !== "unknown") setText("");
    if (feedback) input.current?.focus({ preventScroll: true });
  }, [feedback]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!active) onEnterWhenDone?.();
    else if (text.trim()) onGuess(text);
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
