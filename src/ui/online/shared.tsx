import type { RoomView } from "../../shared/protocol";
import { MIN_PLAYERS } from "../../shared/rules";
import { OfflineIcon } from "../icons";
import type { RoomClient } from "./roomClient";

export interface RoomScreenProps {
  client: RoomClient;
  view: RoomView;
  /** The connection is lost. The last known view stays on the screen. */
  offline: boolean;
  error: string | null;
  onLeave: () => void;
}

export const me = (view: RoomView) => view.players.find((p) => p.id === view.you);

/** Why the host cannot start yet, or null when everything is ready. */
export function startBlocker(view: RoomView, offline: boolean): string | null {
  if (offline) return "Waiting for the connection.";
  const missing = MIN_PLAYERS - view.players.filter((p) => p.connected).length;
  return missing > 0 ? `You need at least ${MIN_PLAYERS} connected players.` : null;
}

export function ReconnectingBanner() {
  return (
    <p className="reconnecting" role="status">
      <OfflineIcon size={20} /> Reconnecting...
    </p>
  );
}

export const joinNames = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
