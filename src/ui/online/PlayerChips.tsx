import type { RoomView } from "../../shared/protocol";
import { plural } from "../game/feedback";
import { CheckIcon, EyeIcon, OfflineIcon } from "../icons";

/** Everyone's score. During the reveal also what each player got for this round. */
export function PlayerChips({ view }: { view: RoomView }) {
  const results = new Map(view.reveal?.results.map((r) => [r.playerId, r]));
  return (
    <ul className="chips" aria-label="Players" data-count={view.players.length}>
      {view.players.map((p) => {
        const result = results.get(p.id);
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
            {result && (
              <span className={`chip-gain ${result.points > 0 ? "is-good" : ""}`}>
                <span aria-hidden="true">{view.round?.suddenDeath ? "" : "+"}{result.points}</span>
                <span className="sr-only">{plural(result.points, "point")} this round</span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
