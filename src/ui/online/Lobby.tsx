import { useEffect, useId, useState } from "react";
import { MAX_PLAYERS, type Settings } from "../../shared/rules";
import { Page } from "../Page";
import { SettingsForm } from "../SettingsForm";
import { CopyLink } from "./CopyLink";
import { me, ReconnectingBanner, startBlocker, type RoomScreenProps } from "./shared";

interface Props extends RoomScreenProps {
  /** Set when changing settings after a game: goes back to the results. */
  onDone?: () => void;
}

export function Lobby({ client, view, offline, error, onLeave, onDone }: Props) {
  const reasonId = useId();
  const isHost = !!me(view)?.isHost;
  const { players, code } = view;

  return (
    <Page
      title={onDone ? "Change settings" : "Room"} onBack={onDone ?? onLeave} backLabel={onDone ? "Back to results" : "Leave room"}
      className="lobby"
    >
      {offline && <ReconnectingBanner />}
      <div className="lobby-columns">
        <section className="card lobby-people">
          <div className="room-code">
            <p>Room code</p>
            <strong aria-label={code.split("").join(" ")}>{code}</strong>
            <CopyLink code={code} />
          </div>
          <h2>Players <span className="soft">{players.length} of {MAX_PLAYERS}</span></h2>
          <ul className="player-list">
            {players.map((p) => (
              <li key={p.id} className={p.connected ? "" : "is-offline"}>
                <i className="player-color" style={{ background: `var(--player-${p.color})` }} />
                <span className="player-name">{p.name}</span>
                {p.id === view.you && <span className="tag">You</span>}
                {p.isHost && <span className="tag tag-host">Host</span>}
                {!p.connected && <span className="tag">Disconnected</span>}
              </li>
            ))}
          </ul>
        </section>
        <section className="card form">
          {isHost ? (
            <HostSettings view={view} client={client} offline={offline} error={error} reasonId={reasonId} again={!!onDone} />
          ) : (
            <>
              <h2>This game</h2>
              <SettingsForm settings={view.settings} online />
              <p className="waiting" role="status">Waiting for the host to start.</p>
            </>
          )}
        </section>
      </div>
    </Page>
  );
}

type HostProps = Pick<RoomScreenProps, "view" | "client" | "offline" | "error"> & { reasonId: string; again: boolean };

function HostSettings({ view, client, offline, error, reasonId, again }: HostProps) {
  // Only the host edits, so the local copy leads. It may be incomplete (no continent chosen).
  const [settings, setSettings] = useState<Settings>(view.settings);
  const complete = settings.continents.length > 0;
  const unsent = complete && JSON.stringify(settings) !== JSON.stringify(view.settings);

  // Changes made just before the connection dropped are sent again.
  useEffect(() => {
    if (!offline && unsent) client.send({ type: "settings", settings });
  }, [offline]);

  function change(next: Settings) {
    setSettings(next);
    if (next.continents.length > 0) client.send({ type: "settings", settings: next });
  }

  const reason = startBlocker(view, offline) ?? (complete ? null : "Choose at least one continent.");
  return (
    <>
      <SettingsForm settings={settings} onChange={change} disabled={offline} online />
      {error && <p className="field-error" role="alert">{error}</p>}
      <div>
        <button
          type="button" className="btn btn-primary btn-big" disabled={!!reason} aria-describedby={reason ? reasonId : undefined}
          onClick={() => client.send({ type: "start" })}
        >
          {again ? "Start rematch" : "Start game"}
        </button>
        {reason && <p id={reasonId} className="start-reason">{reason}</p>}
      </div>
    </>
  );
}
