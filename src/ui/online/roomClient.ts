import { MAX_PLAYERS, MAX_TRIES } from "../../shared/rules";
import type { ClientMessage, ErrorCode, RoomInfoResponse, RoomView, ServerMessage } from "../../shared/protocol";
import type { Feedback } from "../game/feedback";
import type { Seat } from "../storage";

export const PING_MS = 25_000;
const PONG_TIMEOUT_MS = 10_000;
/** Shorter when there is a reason to doubt the connection. */
const WAKE_TIMEOUT_MS = 3_000;
const RETRY_MS = [500, 1000, 2000, 4000, 8000];

/** Close codes sent by the server. */
export const CLOSE_JOIN_FAILED = 4000;
export const CLOSE_REPLACED = 4001;

export type Connection =
  | "connecting"
  | "open"
  | "reconnecting"
  /** Opened in another tab. */
  | "replaced"
  /** Joining was refused, see `error`. */
  | "failed";

export interface RoomSnapshot {
  connection: Connection;
  view: RoomView | null;
  feedback: Feedback | null;
  error: string | null;
}

export function errorText(code: ErrorCode, room: string): string {
  switch (code) {
    case "room-not-found":
      return `There is no room ${room}. Check the code with your friend.`;
    case "room-full":
      return `Room ${room} is full. A room fits ${MAX_PLAYERS} players.`;
    case "game-in-progress":
      return `The game in room ${room} has already started. Try again when it is over.`;
    case "bad-name":
      return "That nickname does not work. Please choose another one.";
    case "not-host":
      return "Only the host can do that.";
    case "need-players":
      return "You need at least 2 connected players to start.";
    default:
      return "That did not work. Please try again.";
  }
}

/** Keeps one player connected to one room. A store for useSyncExternalStore. */
export class RoomClient {
  private snapshot: RoomSnapshot = { connection: "connecting", view: null, feedback: null, error: null };
  private readonly listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private failures = 0;
  private seq = 0;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private pingTimer?: ReturnType<typeof setInterval>;
  private pongTimer?: ReturnType<typeof setTimeout>;
  /** Server time minus performance.now(), which a wrong or changed local clock does not affect. */
  private clockOffset = 0;

  private readonly code: string;
  private readonly seat: Seat;
  constructor(code: string, seat: Seat) {
    this.code = code;
    this.seat = seat;
  }

  readonly getSnapshot = (): RoomSnapshot => this.snapshot;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly serverNow = (): number => performance.now() + this.clockOffset;

  private set(change: Partial<RoomSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of this.listeners) listener();
  }

  /** Connects now, also when waiting to retry. */
  readonly connect = (): void => {
    this.dropSocket();
    if (this.snapshot.connection === "replaced") this.set({ connection: "connecting" });
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${scheme}://${location.host}/api/rooms/${this.code}/ws`);
    this.socket = socket;
    let opened = false;
    let joinError: ErrorCode | null = null;

    socket.onopen = () => {
      opened = true;
      this.send({ type: "join", name: this.seat.name, token: this.seat.token });
      this.pingTimer = setInterval(() => this.ping(socket), PING_MS);
    };
    socket.onmessage = (event: MessageEvent) => {
      if (event.data === "pong") {
        clearTimeout(this.pongTimer);
        this.pongTimer = undefined;
        return;
      }
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data as string) as ServerMessage;
      } catch {
        return;
      }
      if (message.type === "error") {
        joinError = message.code;
        // Before joining, the close that follows decides what to show.
        if (this.snapshot.connection === "open") this.set({ error: errorText(message.code, this.code) });
      } else {
        this.receive(message);
      }
    };
    socket.onclose = (event: CloseEvent) => {
      if (this.socket !== socket) return;
      this.dropSocket();
      if (event.code === CLOSE_REPLACED) this.set({ connection: "replaced" });
      else if (event.code === CLOSE_JOIN_FAILED) this.fail(joinError ?? "bad-message");
      else {
        this.retryLater();
        if (!opened) void this.checkRoom();
      }
    };
  };

  private receive(message: Exclude<ServerMessage, { type: "error" }>): void {
    const { view: before, feedback } = this.snapshot;
    if (message.type === "state") {
      const { view } = message;
      this.failures = 0;
      this.clockOffset = view.serverNow - performance.now();
      const sameRound = view.round !== null && view.round.number === before?.round?.number;
      // After Skip or a timeout, the message about an earlier guess is out of date.
      const { myTurn } = view;
      const gaveUp = !!myTurn?.done && !myTurn.correct && myTurn.wrong.length < MAX_TRIES;
      const samePhase = view.phase === before?.phase;
      this.set({
        view,
        connection: "open",
        feedback: sameRound && !gaveUp ? feedback : null,
        error: samePhase ? this.snapshot.error : null,
      });
      return;
    }
    if (message.type !== "result" || message.result === "ignored" || message.round !== before?.round?.number) return;
    // The result comes before the state that counts it.
    const wrong = before.myTurn?.wrong ?? [];
    const counted = message.result === "wrong" && !(message.guessId && wrong.includes(message.guessId)) ? 1 : 0;
    const inLetters = before.round.prompt.mode === "letters";
    const triesLeft = Math.max(0, MAX_TRIES - wrong.length - counted);
    this.set({
      feedback: {
        seq: ++this.seq,
        result: message.result,
        countryId: message.guessId,
        triesLeft,
        points: message.result !== "correct" ? 0 : inLetters ? (before.myTurn?.found?.length ?? 0) + 1 : triesLeft,
      },
    });
  }

  private fail(code: ErrorCode): void {
    this.set({ connection: "failed", error: errorText(code, this.code) });
  }

  private retryLater(): void {
    this.set({ connection: "reconnecting" });
    const wait = RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]!;
    // Spread out, so that a room does not come back all at once.
    this.retryTimer = setTimeout(this.connect, wait * (0.8 + Math.random() * 0.4));
  }

  /** A socket that never opened does not say why. The room may simply not exist. */
  private async checkRoom(): Promise<void> {
    try {
      const response = await fetch(`/api/rooms/${this.code}`);
      const info = (await response.json()) as RoomInfoResponse;
      if (info.exists === false && this.snapshot.connection === "reconnecting") {
        this.dropSocket();
        this.fail("room-not-found");
      }
    } catch {
      // No connection at all: keep trying.
    }
  }

  private ping(socket: WebSocket, timeout = PONG_TIMEOUT_MS): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    this.pongTimer ??= setTimeout(() => {
      if (this.socket !== socket) return;
      // Dead without a close event, for example after changing networks.
      this.dropSocket();
      this.retryLater();
    }, timeout);
    socket.send("ping");
  }

  /** When the network or the tab comes back: retries at once, or checks that the connection still works. */
  readonly wake = (): void => {
    if (this.snapshot.connection === "open" && this.socket) {
      clearTimeout(this.pongTimer);
      this.pongTimer = undefined;
      this.ping(this.socket, WAKE_TIMEOUT_MS);
    } else if (this.snapshot.connection === "reconnecting" && !this.socket && document.visibilityState !== "hidden") this.connect();
  };

  readonly send = (message: ClientMessage): void => {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  };

  private dropSocket(): void {
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    clearTimeout(this.pongTimer);
    this.pongTimer = undefined;
    const { socket } = this;
    this.socket = null;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = null;
    if (socket.readyState === WebSocket.CONNECTING) socket.onopen = () => socket.close();
    else socket.close();
  }

  /** `leave` gives up the seat, otherwise the player can come back. */
  readonly stop = (leave: boolean): void => {
    if (leave) this.send({ type: "leave" });
    this.dropSocket();
  };
}
