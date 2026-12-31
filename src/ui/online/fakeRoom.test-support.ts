import { countryName, findCountryByName } from "../../shared/countries";
import type { ClaimView, ClientMessage, ErrorCode, PlayerView, RevealView, RoomView, ServerMessage } from "../../shared/protocol";
import {
  applyGuess, buildDeck, countriesWith, DEFAULT_SETTINGS, endTurn, leaders, newTurn, REVEAL_MS, roundMs, type Settings, type Turn,
} from "../../shared/rules";

/*
 * A room with one real player ("you") and scripted others, for tests only.
 * It speaks protocol.ts but has no timers: the test decides when others play and rounds end.
 */

export interface FakePlayer {
  name: string;
  /** Points for each round, in order. Sudden death rounds continue the list. */
  points?: number[];
}

export interface FakeRoomOptions {
  code?: string;
  settings?: Settings;
  others?: FakePlayer[];
  youAreHost?: boolean;
  /** The countries to ask, instead of random ones. Sudden death continues the list. */
  deck?: string[];
  rounds?: number;
  /** Refuses to join with this error. */
  refuse?: ErrorCode;
  /** Difference between the server's and the local clock. */
  clockOffset?: number;
}

export class FakeRoom {
  readonly code: string;
  readonly received: ClientMessage[] = [];
  readonly tokens: string[] = [];
  pings = 0;
  answerPings = true;
  /** A dead connection: "in" loses what the player sends, "out" what the room answers. */
  loses: "in" | "out" | null = null;
  settings: Settings;
  phase: RoomView["phase"] = "lobby";
  players: PlayerView[];
  champions: string[] = [];
  refuse: ErrorCode | undefined;

  private readonly options: FakeRoomOptions;
  private readonly scripts = new Map<string, number[]>();
  private deck: string[] = [];
  private round = 0;
  private endsAt = 0;
  private turn: Turn = newTurn();
  private reveal: RevealView | null = null;
  private claims: ClaimView[] = [];
  private emit: ((data: string) => void) | null = null;
  private shut: ((code: number) => void) | null = null;

  constructor(options: FakeRoomOptions = {}) {
    this.options = options;
    this.code = options.code ?? "ABCD";
    this.settings = options.settings ?? DEFAULT_SETTINGS;
    this.refuse = options.refuse;
    const others = options.others ?? [{ name: "Ben" }];
    this.players = others.map((other, i) => this.seat(`p${i + 1}`, other.name, i + 1));
    others.forEach((other, i) => this.scripts.set(`p${i + 1}`, other.points ?? []));
  }

  private seat(id: string, name: string, color: number): PlayerView {
    return { id, name, color, score: 0, connected: true, isHost: false, done: false, playing: true };
  }
  private now = () => Date.now() + (this.options.clockOffset ?? 0);
  private get total() {
    return this.options.rounds ?? this.deck.length;
  }
  private get answers() {
    const { mode, continents } = this.settings;
    return mode === "letters" ? countriesWith(this.answer, continents).map((c) => c.id) : [this.answer];
  }
  private get answer() {
    return this.deck[(this.round - 1) % this.deck.length]!;
  }
  get you(): PlayerView | undefined {
    return this.players.find((p) => p.id === "you");
  }

  /* Connection */

  connect(emit: (data: string) => void, shut: (code: number) => void): void {
    this.emit = emit;
    this.shut = shut;
  }
  /** Ends the connection from the server's side. */
  drop(code = 1006): void {
    const { shut } = this;
    this.emit = this.shut = null;
    shut?.(code);
  }
  private say(message: ServerMessage): void {
    if (this.loses !== "out") this.emit?.(JSON.stringify(message));
  }

  handle(data: string): void {
    if (this.loses === "in") return;
    if (data === "ping") {
      this.pings++;
      if (this.answerPings && !this.loses) this.emit?.("pong");
      return;
    }
    const message = JSON.parse(data) as ClientMessage;
    this.received.push(message);
    switch (message.type) {
      case "join":
        this.tokens.push(message.token);
        if (this.refuse) {
          this.say({ type: "error", code: this.refuse, message: this.refuse });
          this.drop(4000);
          return;
        }
        if (!this.you) {
          this.players.unshift(this.seat("you", message.name, 0));
          const host = this.options.youAreHost === false ? this.players[1] : this.players[0];
          if (host) host.isHost = true;
        }
        break;
      case "settings":
        this.settings = message.settings;
        break;
      case "start":
        this.start();
        return;
      case "guess": {
        if (this.phase !== "playing" || message.round !== this.round) return;
        const guessId = this.settings.mode === "find" ? message.value : findCountryByName(message.value);
        if (this.claims.some((c) => c.countryId === guessId && c.playerId !== "you")) {
          this.say({ type: "result", round: this.round, result: "taken", guessId });
          return;
        }
        const { turn, result } = applyGuess(this.turn, this.answer, message.value, this.settings);
        if (this.settings.mode === "letters" && result === "correct") this.claim("you", guessId!);
        this.turn = turn;
        this.say({ type: "result", round: this.round, result, guessId });
        this.you!.done = turn.done;
        break;
      }
      case "skip":
        this.turn = endTurn(this.turn);
        this.you!.done = true;
        break;
      case "leave":
        this.players = this.players.filter((p) => p.id !== "you");
        return;
    }
    this.checkAllDone();
    this.send();
  }

  /* What the test can make happen */

  start(): void {
    this.deck = this.options.deck ?? buildDeck(this.settings);
    this.round = 0;
    this.champions = [];
    for (const p of this.players) Object.assign(p, { score: 0, playing: true });
    this.startRound();
  }
  private startRound(): void {
    this.round++;
    this.turn = newTurn();
    this.claims = [];
    this.reveal = null;
    this.phase = "playing";
    this.endsAt = this.now() + roundMs(this.settings);
    for (const p of this.players) p.done = false;
    this.send();
  }
  private claim(playerId: string, countryId: string): void {
    const { name, color } = this.players.find((p) => p.id === playerId)!;
    this.claims.push({ countryId, playerId, name, color });
  }
  /** Letters mode: another player names a country first. */
  otherClaims(playerId: string, countryId: string): void {
    this.claim(playerId, countryId);
    this.send();
  }
  /** The scripted players finish the round. It ends when you are done too. */
  othersPlay(): void {
    for (const p of this.players) if (p.id !== "you") p.done = true;
    this.checkAllDone();
    this.send();
  }
  timeUp(): void {
    this.endRound();
    this.send();
  }
  private checkAllDone(): void {
    if (this.phase === "playing" && this.players.every((p) => p.done || !p.playing || !p.connected)) this.endRound();
  }
  private endRound(): void {
    const results = this.players
      .filter((p) => p.playing)
      .map((p) => {
        const mine = endTurn(this.turn);
        const points = p.id === "you" ? mine.points : (this.scripts.get(p.id)?.[this.round - 1] ?? 0);
        return { playerId: p.id, points, correct: points > 0, wrong: p.id === "you" ? mine.wrong : [] };
      });
    this.turn = endTurn(this.turn);
    if (this.round <= this.total)
      for (const r of results) this.players.find((p) => p.id === r.playerId)!.score += r.points;
    for (const p of this.players) p.done = true;
    this.phase = "reveal";
    this.reveal = { countryId: this.settings.mode === "letters" ? null : this.answer, answers: this.answers, endsAt: this.now() + REVEAL_MS, results };
  }
  /** After the reveal: the next round, sudden death, or the end. */
  next(): void {
    if (this.round < this.total) return this.startRound();
    const points =
      this.round === this.total
        ? this.players.map((p) => [p.id, p.score] as const)
        : this.reveal!.results.map((r) => [r.playerId, r.points] as const);
    const best = leaders(Object.fromEntries(points));
    if (best.length > 1) {
      for (const p of this.players) p.playing = best.includes(p.id);
      return this.startRound();
    }
    this.finish(best);
  }
  finish(champions: string[]): void {
    this.phase = "finished";
    this.reveal = null;
    this.champions = champions;
    this.send();
  }

  view(): RoomView {
    const inRound = this.phase === "playing" || this.phase === "reveal";
    const { mode } = this.settings;
    return {
      code: this.code,
      phase: this.phase,
      settings: this.settings,
      you: "you",
      players: this.players,
      round: inRound
        ? {
            number: this.round,
            total: this.total,
            suddenDeath: this.round > this.total,
            prompt:
              mode === "find" ? { mode, name: countryName(this.answer) }
              : mode === "name" ? { mode, countryId: this.answer }
              : { mode, letter: this.answer, total: this.answers.length },
            ...(mode === "letters" && { claims: this.claims }),
            endsAt: this.endsAt,
          }
        : null,
      myTurn: inRound && this.you?.playing ? this.turn : null,
      reveal: this.reveal,
      champions: this.champions,
      serverNow: this.now(),
    };
  }
  send(): void {
    this.say({ type: "state", view: this.view() });
  }
}

/** A stand-in for the browser's WebSocket that talks to `room`. */
export function fakeSocketClass(room: FakeRoom) {
  return class FakeWebSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSED = 3;
    static readonly urls: string[] = [];
    /** Set to true to let new connections fail. */
    static offline = false;

    readyState = 0;
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onclose: ((event: { code: number }) => void) | null = null;

    constructor(url: string) {
      FakeWebSocket.urls.push(url);
      setTimeout(() => {
        if (FakeWebSocket.offline) return this.end(1006);
        this.readyState = 1;
        room.connect(
          (data) => this.readyState === 1 && this.onmessage?.({ data }),
          (code) => this.end(code),
        );
        this.onopen?.();
      });
    }
    private end(code: number) {
      this.readyState = 3;
      this.onclose?.({ code });
    }
    send(data: string) {
      if (this.readyState === 1) room.handle(data);
    }
    close() {
      this.readyState = 3;
    }
  };
}
