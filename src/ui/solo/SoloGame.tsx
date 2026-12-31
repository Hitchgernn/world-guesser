import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { countryName } from "../../shared/countries";
import { countriesWith, type Settings } from "../../shared/rules";
import { ConfirmDialog } from "../Dialog";
import { GameScreen } from "../game/GameScreen";
import { useLeaveGuard } from "../router";
import { play } from "../sound/sound";
import { loadBest } from "../storage";
import { currentQuestion, currentTurn, soloReducer, startSolo, summarize } from "./solo";
import { SoloResult } from "./SoloResult";

export const AUTO_NEXT_MS = 2000;

interface Props {
  settings: Settings;
  onPlayAgain: () => void;
  onSettings: () => void;
}

export function SoloGame({ settings, onPlayAgain, onSettings }: Props) {
  const [state, dispatch] = useReducer(soloReducer, settings, (s) => startSolo(s));
  const [bestBefore] = useState(() => loadBest(settings));
  const [leaving, setLeaving] = useState(false);
  const { phase, turns } = state;
  useLeaveGuard(phase !== "finished", () => setLeaving(true));

  const guess = useCallback((value: string) => dispatch({ type: "guess", value }), []);
  const next = useCallback(() => dispatch({ type: "next" }), []);
  const turn = currentTurn(state);
  const question = currentQuestion(state);
  const { mode, continents } = settings;
  const letters = mode === "letters";
  const answers = useMemo(
    () => (letters ? countriesWith(question, continents).map((c) => c.id) : []),
    [letters, question, continents],
  );
  const ended = phase === "answer";

  const autoNext = phase === "answer" && turn.correct && !leaving;
  useEffect(() => {
    if (!autoNext) return;
    const timer = setTimeout(next, AUTO_NEXT_MS);
    return () => clearTimeout(timer);
  }, [autoNext, turns.length, next]);

  const enterIsNext = phase === "answer" && !leaving;
  useEffect(() => {
    if (!enterIsNext) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.repeat) return;
      // Buttons and the name input handle Enter themselves.
      if ((event.target as Element).closest?.("button, input, a")) return;
      next();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enterIsNext, next]);

  const summary = summarize(state);
  const good = summary.score >= summary.max / 2;
  useEffect(() => {
    if (phase === "finished") play(good ? "victory" : "finish");
  }, [phase, good]);
  if (phase === "finished") {
    return (
      <SoloResult settings={settings} summary={summary} bestBefore={bestBefore} onPlayAgain={onPlayAgain} onSettings={onSettings} />
    );
  }

  const last = turns.length === state.deck.length;
  return (
    <GameScreen
      mode={mode} continents={continents} roundKey={turns.length} roundLabel={`Round ${turns.length}/${state.deck.length}`}
      promptName={mode === "find" ? countryName(question) : undefined} promptId={mode === "name" ? question : undefined}
      list={letters ? { letter: question, total: answers.length, answers: ended ? answers : undefined } : undefined}
      turn={turn} answerId={ended && !letters ? question : undefined} score={summary.score} feedback={state.feedback}
      onPick={guess} onGuessName={guess} onSkip={() => dispatch({ type: "skip" })} onLeave={() => setLeaving(true)}
      action={ended ? { label: last ? "Results" : "Next", onClick: next } : undefined}
    >
      {leaving && (
        <ConfirmDialog
          title="Leave this game?" text="Your score so far will be lost." confirmLabel="Leave" cancelLabel="Keep playing"
          onConfirm={onSettings} onCancel={() => setLeaving(false)}
        />
      )}
    </GameScreen>
  );
}
