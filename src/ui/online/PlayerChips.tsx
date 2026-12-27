import type { RoomView } from "../../shared/protocol";
import { plural } from "../game/feedback";
import { CheckIcon, EyeIcon, OfflineIcon } from "../icons";

/** Everyone's score. During the reveal also what each player got for this round. */
export function PlayerChips({ view }: { view: RoomView }) {
  const { round, reveal } = view;
  const gains = new Map(reveal?.results.map((r) => [r.playerId, r.points]));
  // Sudden death points are not part of the score, so a race needs them here while it runs.
  if (!reveal && round?.suddenDeath && round.claims)
    for (const p of view.players) if (p.playing) gains.set(p.id, round.claims.filter((c) => c.playerId === p.id).length);
  return (
    <ul className="chips" aria-label="Players" data-count={view.players.length}>
      {view.players.map((p) => {
        const gain = gains.get(p.id);
        const state = !p.connected ? "disconnected" : !p.playing ? "watching" : p.done && !view.reveal ? "done" : "";
        return (
          <li
            key={p.id} data-player={p.id}
            className={`chip ${p.id === view.you ? "is-you" : ""} ${p.connected ? "" : "is-offline"} ${p.playing ? "" : "is-out"}`}
          >
            <i className="chip-color" style={{ background: `var(--player-${p.color})` }}>
              {state === "disconnected" && <OfflineIcon size={14} />}
              {state === "watching" && <EyeIcon size={14} />}
              {state === "done" && <CheckIcon size={14} />}
            </i>
            <span className="chip-name">{p.name}</span>
            {p.id === view.you && <span className="sr-only">(you)</span>}
            {state && <span className="sr-only">, {state}, </span>}
            <span className="chip-score">{p.score}</span>
            {gain !== undefined && (
              <span className={`chip-gain ${gain > 0 ? "is-good" : ""}`}>
                <span aria-hidden="true">{round?.suddenDeath ? "" : "+"}{gain}</span>
                <span className="sr-only">{plural(gain, "point")} this round</span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
