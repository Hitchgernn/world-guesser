import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { preloadWorld } from "../../map/world";
import { JoinForm } from "../JoinForm";
import { Page } from "../Page";
import { currentPath, navigate, up } from "../router";
import { play } from "../sound/sound";
import { dropSeat, loadSeat, takeSeat, type Seat } from "../storage";
import { EndScreen } from "./EndScreen";
import { Lobby } from "./Lobby";
import { OnlineGame } from "./OnlineGame";
import { RoomClient } from "./roomClient";

/** Asks for a nickname first, unless this tab already has a seat in the room. */
export default function RoomPage({ code }: { code: string }) {
  const [seat, setSeat] = useState(() => loadSeat(code));
  const [error, setError] = useState<string>();

  if (seat) {
    return (
      <Room
        code={code} seat={seat}
        onFailed={(text) => {
          dropSeat(code);
          setError(text);
          setSeat(null);
        }}
      />
    );
  }
  return (
    <JoinForm
      initialCode={code} error={error}
      onJoin={(chosen, name) => {
        const next = takeSeat(chosen, name);
        if (chosen === code) setSeat(next);
        else navigate(`/room/${chosen}`, { replace: true });
      }}
    />
  );
}

function Room({ code, seat, onFailed }: { code: string; seat: Seat; onFailed: (error: string) => void }) {
  const [client] = useState(() => new RoomClient(code, seat));
  const { connection, view, feedback, error } = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    const path = currentPath();
    client.connect();
    window.addEventListener("online", client.wake);
    document.addEventListener("visibilitychange", client.wake);
    return () => {
      window.removeEventListener("online", client.wake);
      document.removeEventListener("visibilitychange", client.wake);
      // Going to another page gives up the seat, with the button or with Back.
      const left = currentPath() !== path;
      if (left) dropSeat(code);
      client.stop(left);
    };
  }, [client, code]);

  useEffect(preloadWorld, []);

  const failed = connection === "failed";
  useEffect(() => {
    if (failed) onFailed(error ?? "Could not join the room.");
  }, [failed]);

  const phase = view?.phase;
  useEffect(() => {
    if (phase !== "finished") setEditing(false);
  }, [phase]);
  const won = !!view?.champions.includes(view.you);
  const lastPhase = useRef(phase);
  useEffect(() => {
    // Not when coming back to a game that was already over.
    if (phase === "finished" && lastPhase.current && lastPhase.current !== phase) play(won ? "victory" : "finish");
    lastPhase.current = phase;
  }, [phase, won]);

  const leave = () => up("/");

  if (connection === "replaced") {
    return (
      <Page title="Open in another tab" onBack={leave} backLabel="Back to start" className="page-narrow">
        <section className="card form">
          <p>You are playing in room {code} in another tab or window, so this one has stopped.</p>
          <button type="button" className="btn btn-primary btn-big" onClick={client.connect}>Play here instead</button>
        </section>
      </Page>
    );
  }

  if (!view) {
    return (
      <Page title={`Room ${code}`} onBack={leave} backLabel="Back to start" className="page-narrow">
        <section className="card form">
          <p role="status">
            {connection === "reconnecting" ? "Cannot reach the room yet. Trying again..." : "Joining the room..."}
          </p>
        </section>
      </Page>
    );
  }

  const offline = connection !== "open";
  const shared = { client, view, offline, error, onLeave: leave };
  if (view.round && (view.phase === "playing" || view.phase === "reveal")) {
    return <OnlineGame {...shared} round={view.round} feedback={feedback} />;
  }
  if (view.phase === "finished" && !editing) return <EndScreen {...shared} onSettings={() => setEditing(true)} />;
  return <Lobby {...shared} onDone={view.phase === "finished" ? () => setEditing(false) : undefined} />;
}
