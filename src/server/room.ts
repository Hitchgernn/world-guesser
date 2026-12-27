import { DurableObject } from "cloudflare:workers";
import type { ErrorCode, RoomInfoResponse, ServerMessage } from "../shared/protocol";
import { createRoom, isAbandoned, nextDeadline, roomInfo, step, viewFor, type RoomEvent, type RoomState } from "./game";
import { randomNumber } from "./random";

export const CLOSE = { left: 1000, tooManyMessages: 1008, joinFailed: 4000, openedElsewhere: 4001 } as const;
export const MAX_MESSAGE_BYTES = 1024;
export const MAX_MESSAGES_PER_SECOND = 20;
/** A restart of the object can drop sockets without a close event, so rooms in use look for that at times. */
export const IDLE_CHECK_MS = 60 * 60_000;

/** Browsers ping every 25 seconds, or every minute in a background tab. Longer silence means a dead socket. */
export const SILENT_MS = 150_000;
/** Real clients join right after connecting, so only a few sockets can be waiting to join. */
export const MAX_WAITING_SOCKETS = 8;

const STORAGE_KEY = "room";

const ERROR_TEXT: Record<ErrorCode, string> = {
  "room-not-found": "This room does not exist.",
  "room-full": "This room is full.",
  "game-in-progress": "A game is running in this room.",
  "bad-name": "Please choose another name.",
  "not-host": "Only the host can do this.",
  "need-players": "At least 2 players are needed.",
  "bad-message": "The server did not understand this message.",
};

/** One room: connects the rules in game.ts to sockets, storage, and the alarm. */
export class Room extends DurableObject<Env> {
  private state: RoomState | null;
  /** The state that is stored and that the players have seen. */
  private saved: RoomState | null;
  /** The alarm set by this instance. Unknown after a restart, then it is just set again. */
  private alarmAt: number | null = null;
  private readonly traffic = new WeakMap<WebSocket, { since: number; count: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.state = this.saved = ctx.storage.kv.get<RoomState>(STORAGE_KEY) ?? null;
    this.dropLostPlayers();
  }

  /** Returns false if the room already exists. */
  create(code: string): boolean {
    if (this.state) return false;
    this.state = createRoom(code, Date.now());
    this.commit();
    return true;
  }

  info(): RoomInfoResponse {
    return this.state ? roomInfo(this.state) : { exists: false };
  }

  /** WebSocket upgrades only; the Worker has checked the request. */
  override fetch(): Response {
    const { 0: client, 1: server } = new WebSocketPair();
    if (this.state) {
      const waiting = this.ctx.getWebSockets().filter((ws) => !playerOf(ws));
      if (waiting.length >= MAX_WAITING_SOCKETS) for (const ws of waiting) this.close(ws, 1008, "Did not join");
      this.ctx.acceptWebSocket(server);
    } else {
      // A hibernatable socket closed before the response is sent would stay open for 10 more seconds.
      server.accept();
      this.reject(server, "room-not-found");
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (this.isFlooding(ws)) {
      this.close(ws, CLOSE.tooManyMessages, "Too many messages");
      return;
    }
    if (!this.state) return this.reject(ws, "room-not-found");

    const message = parseMessage(data);
    const playerId = playerOf(ws);
    if (message?.type === "join" && !playerId) return this.join(ws, message);
    const event = message && playerId ? toEvent(message, playerId) : null;
    if (!event) return this.sendError(ws, "bad-message");

    if (event.type === "leave") ws.serializeAttachment(null);
    const before = this.state;
    const { error, result } = this.apply(event);
    if (result) this.send(ws, result);
    if (error) this.sendError(ws, error);
    // The others must not notice a wrong guess that does not end the turn, so only this player gets the new state.
    const sameRound = this.state.phase === before.phase && this.state.round?.number === before.round?.number;
    const quiet = sameRound && result && result.result !== "correct" && !this.state.round?.turns[playerId!]?.done;
    this.commit(quiet ? ws : undefined);
    if (event.type === "leave") this.close(ws, CLOSE.left, "Left the room");
  }

  override webSocketClose(ws: WebSocket): void {
    this.close(ws, 1000, "");
    this.commit();
  }

  override webSocketError(ws: WebSocket): void {
    this.close(ws, 1011, "");
    this.commit();
  }

  override async alarm(): Promise<void> {
    this.alarmAt = null;
    if (!this.state) return;
    this.dropSilentSockets();
    this.dropLostPlayers();
    if (isAbandoned(this.state, Date.now())) {
      this.state = this.saved = null;
      for (const ws of this.ctx.getWebSockets()) this.reject(ws, "room-not-found");
      await this.ctx.storage.deleteAll();
      return;
    }
    this.apply({ type: "tick" });
    this.commit();
    this.schedule();
  }

  private join(ws: WebSocket, { name, token }: Record<string, unknown>): void {
    if (typeof name !== "string" || typeof token !== "string") return this.reject(ws, "bad-message");
    this.dropSilentSockets();
    const { error } = this.apply({ type: "join", name, token, newId: crypto.randomUUID() });
    const player = error ? undefined : this.state?.players.find((p) => p.token === token);
    if (!player) {
      this.reject(ws, error ?? "bad-message");
      return this.commit();
    }

    for (const other of this.ctx.getWebSockets()) {
      if (playerOf(other) !== player.id) continue;
      other.serializeAttachment(null);
      this.close(other, CLOSE.openedElsewhere, "Opened elsewhere");
    }
    ws.serializeAttachment({ playerId: player.id, joinedAt: Date.now() });
    // Taking over an open seat changes nothing for the others, but this socket has not seen the room yet.
    if (this.state === this.saved) this.sendView(ws);
    this.commit();
  }

  private apply(event: RoomEvent): Pick<ReturnType<typeof step>, "error" | "result"> {
    if (!this.state) return {};
    const { state, ...reply } = step(this.state, event, { now: Date.now(), random: randomNumber });
    this.state = state;
    return reply;
  }

  /** Stores the state and shows it to everybody, or only to one player, if it changed. */
  private commit(only?: WebSocket): void {
    if (!this.state || this.state === this.saved) return;
    this.saved = this.state;
    this.ctx.storage.kv.put(STORAGE_KEY, this.state);
    this.schedule();
    for (const ws of only ? [only] : this.ctx.getWebSockets()) this.sendView(ws);
  }

  private schedule(): void {
    if (!this.state) return;
    const now = Date.now();
    const deadline = nextDeadline(this.state);
    if (deadline === null && this.alarmAt !== null && this.alarmAt > now && this.alarmAt <= now + IDLE_CHECK_MS) return;
    const time = deadline ?? now + IDLE_CHECK_MS;
    if (time === this.alarmAt) return;
    this.alarmAt = time;
    void this.ctx.storage.setAlarm(time);
  }

  /** Players whose socket is gone without a close event count as disconnected. */
  private dropLostPlayers(): void {
    const online = new Set(this.ctx.getWebSockets().map(playerOf));
    for (const p of this.state?.players ?? []) {
      if (p.connected && !online.has(p.id)) this.apply({ type: "disconnect", playerId: p.id });
    }
  }

  /** A phone that lost its network does not close its socket, but it stops sending pings. */
  private dropSilentSockets(): void {
    const limit = Date.now() - SILENT_MS;
    for (const ws of this.ctx.getWebSockets()) {
      const joinedAt = attachmentOf(ws)?.joinedAt;
      const pinged = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      if (joinedAt !== undefined && Math.max(joinedAt, pinged) < limit) this.close(ws, 1001, "No sign of life");
    }
  }

  /** Closes a socket, and if it still had a seat, marks that player as disconnected. */
  private close(ws: WebSocket, code: number, reason: string): void {
    const playerId = playerOf(ws);
    try {
      ws.serializeAttachment(null);
      ws.close(code, reason);
    } catch {
      // Already closed.
    }
    if (!playerId) return;
    this.apply({ type: "disconnect", playerId });
    this.commit();
  }

  private reject(ws: WebSocket, code: ErrorCode): void {
    this.sendError(ws, code);
    this.close(ws, CLOSE.joinFailed, code);
  }

  private sendView(ws: WebSocket): void {
    const playerId = playerOf(ws);
    if (playerId && this.state) this.send(ws, { type: "state", view: viewFor(this.state, playerId, Date.now()) });
  }

  private sendError(ws: WebSocket, code: ErrorCode): void {
    this.send(ws, { type: "error", code, message: ERROR_TEXT[code] });
  }

  private send(ws: WebSocket, message: ServerMessage): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // The socket is closing; its close event follows.
    }
  }

  private isFlooding(ws: WebSocket): boolean {
    const now = Date.now();
    let entry = this.traffic.get(ws);
    if (!entry || now - entry.since >= 1000) this.traffic.set(ws, (entry = { since: now, count: 0 }));
    return ++entry.count > MAX_MESSAGES_PER_SECOND;
  }
}

/** The player whose seat this socket holds. */
const playerOf = (ws: WebSocket): string | null => attachmentOf(ws)?.playerId ?? null;

const attachmentOf = (ws: WebSocket) => ws.deserializeAttachment() as { playerId: string; joinedAt: number } | null;

function parseMessage(data: string | ArrayBuffer): Record<string, unknown> | null {
  if (typeof data !== "string" || data.length > MAX_MESSAGE_BYTES) return null;
  if (new TextEncoder().encode(data).length > MAX_MESSAGE_BYTES) return null;
  try {
    const message: unknown = JSON.parse(data);
    return typeof message === "object" && message !== null ? (message as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function toEvent(message: Record<string, unknown>, playerId: string): RoomEvent | null {
  const { type, round, value, settings } = message;
  switch (type) {
    case "start":
    case "leave":
      return { type, playerId };
    case "settings":
      return { type, playerId, settings };
    case "skip":
      return typeof round === "number" ? { type, playerId, round } : null;
    case "guess":
      return typeof round === "number" && typeof value === "string" ? { type, playerId, round, value } : null;
    default:
      return null;
  }
}
