import { useCallback, useState } from "react";
import { COUNTRIES, type Country } from "../../shared/countries";
import type { RoundView } from "../../shared/protocol";
import { LETTERS_REVEAL_MS, roundMs } from "../../shared/rules";
import { ConfirmDialog } from "../Dialog";
import { Countdown, useSecondsLeft } from "../game/Countdown";
import type { Feedback } from "../game/feedback";
import { GameScreen } from "../game/GameScreen";
import { useLeaveGuard } from "../router";
import { PlayerChips } from "./PlayerChips";
import { joinNames, me, ReconnectingBanner, type RoomScreenProps } from "./shared";

function NextIn({ endsAt, now }: { endsAt: number; now: () => number }) {
  return <>Next in {Math.min(LETTERS_REVEAL_MS / 1000, useSecondsLeft(endsAt, now))}</>;
}

interface Props extends RoomScreenProps {
  round: RoundView;
  feedback: Feedback | null;
}

export function OnlineGame({ client, view, offline, round, feedback, onLeave }: Props) {
  const [leaving, setLeaving] = useState(false);
  useLeaveGuard(true, () => setLeaving(true));

  const { number } = round;
  const guess = useCallback((value: string) => client.send({ type: "guess", round: number, value }), [client, number]);

  const { myTurn, reveal, settings, players } = view;
  const { prompt } = round;
  const promptName = prompt.mode === "find" ? prompt.name : undefined;
  // Only used once the player has found it.
  const found: Country | undefined = myTurn?.correct ? COUNTRIES.find((c) => c.name === promptName) : undefined;
  const contenders = players.filter((p) => p.playing);
  const inPlay = contenders.some((p) => p.id === view.you);

  return (
    <GameScreen
      mode={prompt.mode} continents={settings.continents} roundKey={number}
      roundLabel={round.suddenDeath ? `Tiebreak ${number - round.total}` : `Round ${number}/${round.total}`}
      promptName={promptName} promptId={prompt.mode === "name" ? prompt.countryId : undefined}
      list={prompt.mode === "letters" ? { ...prompt, answers: reveal?.answers, claims: round.claims ?? [], you: view.you } : undefined}
      turn={myTurn} answerId={reveal?.countryId ?? undefined} foundId={found?.id} score={me(view)?.score ?? 0} feedback={feedback}
      canGuess={!offline} onPick={guess} onGuessName={guess} onSkip={() => client.send({ type: "skip", round: number })}
      onLeave={() => setLeaving(true)}
      waitingText={
        reveal ? <NextIn endsAt={reveal.endsAt} now={client.serverNow} /> : myTurn ? "Waiting for others" : "Watching"
      }
      suddenDeath={round.suddenDeath} rivalsDone={contenders.filter((p) => p.done && p.id !== view.you).length}
      timer={reveal ? undefined : <Countdown endsAt={round.endsAt} now={client.serverNow} max={roundMs(prompt.mode, round.suddenDeath) / 1000} tense={round.suddenDeath} />}
      extra={
        <div className="under-hud">
          {round.suddenDeath && (
            <p className="sudden" role="status">
              <strong>Sudden death!</strong>{" "}
              {inPlay ? "" : "You are watching. "}Still in: {joinNames(contenders.map((p) => (p.id === view.you ? "you" : p.name)))}
            </p>
          )}
          <PlayerChips view={view} />
        </div>
      }
      banner={offline && <ReconnectingBanner />}
    >
      {leaving && (
        <ConfirmDialog
          title="Leave this game?" text="You will lose your seat and your points. The others keep playing."
          confirmLabel="Leave" cancelLabel="Keep playing" onConfirm={onLeave} onCancel={() => setLeaving(false)}
        />
      )}
    </GameScreen>
  );
}
