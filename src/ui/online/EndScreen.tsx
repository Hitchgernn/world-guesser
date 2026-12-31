import type { PlayerView, RoomView } from "../../shared/protocol";
import { leaders, rankPlayers } from "../../shared/rules";
import { TrophyIcon } from "../icons";
import { Page } from "../Page";
import { settingsLabel } from "../SettingsForm";
import { Confetti } from "./Confetti";
import { joinNames, me, ReconnectingBanner, startBlocker, type RoomScreenProps } from "./shared";

/** Champions first. In sudden death the scores stay equal, so the others rank after the champion. */
export function finalRanking(view: Pick<RoomView, "players" | "champions">): (PlayerView & { rank: number })[] {
  const isChampion = (p: PlayerView) => view.champions.includes(p.id);
  const ranked = rankPlayers(view.players);
  const champions = ranked.filter(isChampion).map((p) => ({ ...p, rank: 1 }));
  const others = ranked.filter((p) => !isChampion(p)).map((p) => ({ ...p, rank: Math.max(p.rank, champions.length + 1) }));
  return [...champions, ...others];
}

export function winText(view: Pick<RoomView, "players" | "champions" | "you">): { title: string; detail: string } {
  const champions = view.players.filter((p) => view.champions.includes(p.id));
  const names = champions.map((p) => (p.id === view.you ? "You" : p.name)).sort((a, b) => Number(b === "You") - Number(a === "You"));
  if (names.length === 0) return { title: "Game over", detail: "" };
  if (names.length > 1) return { title: `${joinNames(names)} share the win!`, detail: "Still tied after sudden death." };
  const tied = leaders(Object.fromEntries(view.players.map((p) => [p.id, p.score])));
  return {
    title: names[0] === "You" ? "You win!" : `${names[0]} wins!`,
    detail: tied.length > 1 && tied.includes(champions[0]!.id) ? "Won in sudden death." : "",
  };
}

export function EndScreen({ client, view, offline, error, onLeave, onSettings }: RoomScreenProps & { onSettings: () => void }) {
  const isHost = !!me(view)?.isHost;
  const blocker = startBlocker(view, offline);
  const { title, detail } = winText(view);

  return (
    <Page title="Final result" onBack={onLeave} backLabel="Leave room" className="end">
      {offline && <ReconnectingBanner />}
      <section className="card result">
        <div className="champion">
          <TrophyIcon />
          <div role="status">
            <h2>{title}</h2>
            {detail && <p className="won-how">{detail}</p>}
          </div>
        </div>
        <ol className="ranking">
          {finalRanking(view).map((p) => (
            <li key={p.id} className={view.champions.includes(p.id) ? "is-champion" : ""}>
              <span className="rank">{p.rank}</span>
              <i className="player-color" style={{ background: `var(--player-${p.color})` }} />
              <span className="player-name">{p.name}</span>
              {p.id === view.you && <span className="tag">You</span>}
              {!p.connected && <span className="tag">Disconnected</span>}
              <strong>{p.score}<span className="sr-only"> points</span></strong>
            </li>
          ))}
        </ol>
        <p className="soft">{settingsLabel(view.settings, true)}</p>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="actions">
          {isHost ? (
            <>
              <button type="button" className="btn btn-primary btn-big" disabled={!!blocker} onClick={() => client.send({ type: "start" })}>
                Rematch
              </button>
              <button type="button" className="btn btn-big" onClick={onSettings}>Change settings</button>
            </>
          ) : (
            <p className="waiting">Waiting for the host to start a rematch.</p>
          )}
          <button type="button" className="btn btn-big" onClick={onLeave}>Leave</button>
        </div>
        {isHost && blocker && <p className="start-reason">{blocker}</p>}
      </section>
      <Confetti />
    </Page>
  );
}
