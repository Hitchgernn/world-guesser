import { countriesIn, countryName, findCountryByName } from "../shared/countries";
import type { ClaimView, ErrorCode, Phase, RoomInfoResponse, RoomView, RoundView, ServerMessage } from "../shared/protocol";
import {
  applyGuess,
  buildDeck,
  countriesWith,
  DEFAULT_SETTINGS,
  endTurn,
  leaders,
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MAX_SUDDEN_DEATH_ROUNDS,
  MIN_PLAYERS,
  newTurn,
  parseSettings,
  questionsFor,
  revealMs,
  roundMs,
  shuffle,
  type Settings,
  type Turn,
} from "../shared/rules";

/** The rules of a room, without sockets, storage, or clocks: `step` turns a state and an event into a new state. */

/** A room nobody is connected to is deleted after this time. */
export const EMPTY_ROOM_MS = 10 * 60_000;
/** A round waits this long for a player who lost the connection, for example by reloading the page. */
export const RETURN_MS = 5_000;
/** Players who lost the connection less than this ago still take part in a new game. */
export const KEEP_SEAT_MS = 60_000;
/** Extra time in the first round, while browsers draw the map. The countdown does not show it. */
export const MAP_MS = 2_000;
export const TOKEN_LENGTH = { min: 16, max: 100 };

export interface Player {
  id: string;
  /** Secret. Must never be part of a message. */
  token: string;
  name: string;
  color: number;
  /** Includes the current round only from its reveal on. */
  score: number;
  connected: boolean;
  /** Set while not connected. */
  disconnectedAt: number | null;
}

export interface Round {
  number: number;
  /** A country id, or a letter in the letters mode. */
  answerId: string;
  endsAt: number;
  /** By player id. Players without a turn only watch. */
  turns: Record<string, Turn>;
  /** Letters mode only: who was first to name each country. */
  claims?: ClaimView[];
}

export interface RoomState {
  code: string;
  phase: Phase;
  settings: Settings;
  /** In join order. New players cannot join a running game, so then all of them are in it. */
  players: Player[];
  /** Null while nobody is connected. */
  hostId: string | null;
  /** The questions of the normal rounds: country ids or letters. */
  deck: string[];
  /** Questions that sudden death must not ask. */
  used: string[];
  round: Round | null;
  suddenDeath: { count: number; contenders: string[] } | null;
  revealEndsAt: number;
  /** The reveal is over, but nobody is there to play the next round. */
  paused: boolean;
  champions: string[];
  /** Since when nobody is connected, or null. */
  emptySince: number | null;
}

export type RoomEvent =
  | { type: "tick" }
  /** `newId` becomes the player's id if the token has no seat yet. */
  | { type: "join"; name: string; token: string; newId: string }
  | { type: "disconnect"; playerId: string }
  | { type: "leave"; playerId: string }
  | { type: "settings"; playerId: string; settings: unknown }
  | { type: "start"; playerId: string }
  | { type: "guess"; playerId: string; round: number; value: string }
  | { type: "skip"; playerId: string; round: number };

export interface Context {
  now: number;
  /** Like Math.random. */
  random: () => number;
}

export interface Step {
  /** The same object as before when nothing changed. */
  state: RoomState;
  error?: ErrorCode;
  result?: Extract<ServerMessage, { type: "result" }>;
}

export const createRoom = (code: string, now: number): RoomState => ({
  code,
  phase: "lobby",
  settings: DEFAULT_SETTINGS,
  players: [],
  hostId: null,
  deck: [],
  used: [],
  round: null,
  suddenDeath: null,
  revealEndsAt: 0,
  paused: false,
  champions: [],
  emptySince: now,
});

export function step(before: RoomState, event: RoomEvent, ctx: Context): Step {
  // Alarms can be late, so every event first ends a phase that is over.
  let current = before;
  if (isPhaseOver(before, ctx.now)) {
    current = structuredClone(before);
    if (current.phase === "playing") startReveal(current, ctx);
    else if (current.players.some((p) => p.connected)) advance(current, ctx);
    else current.paused = true;
  }

  const draft = structuredClone(current);
  const { changed, ...reply } = handle(draft, event, ctx);
  if (!changed) return { state: current, ...reply };
  settle(draft, ctx);
  return { state: draft, ...reply };
}

/** When the room next needs a "tick" or a check for deletion, or null if it only waits for players. */
export function nextDeadline(state: RoomState): number | null {
  const times: number[] = [];
  if (state.phase === "playing" && state.round) times.push(Math.min(state.round.endsAt, roundWaitsUntil(state)));
  if (state.phase === "reveal" && !state.paused) times.push(state.revealEndsAt);
  if (state.emptySince !== null) times.push(state.emptySince + EMPTY_ROOM_MS);
  return times.length > 0 ? Math.min(...times) : null;
}

export const isAbandoned = (state: RoomState, now: number): boolean =>
  state.emptySince !== null && now >= state.emptySince + EMPTY_ROOM_MS;

export const roomInfo = (state: RoomState): RoomInfoResponse => ({
  exists: true,
  phase: state.phase,
  playerCount: state.players.length,
});

/** What one player may see. The answer is only in the reveal, or in the prompt of name mode. */
export function viewFor(state: RoomState, playerId: string, now: number): RoomView {
  const { round, phase, settings } = state;
  const liveScore = settings.mode === "letters" && phase === "playing" && !state.suddenDeath;
  return {
    code: state.code,
    phase,
    settings,
    you: playerId,
    players: state.players.map(({ id, name, color, score, connected }) => ({
      id,
      name,
      color,
      score: score + (liveScore ? (round?.turns[id]?.points ?? 0) : 0),
      connected,
      isHost: id === state.hostId,
      done: round?.turns[id]?.done ?? false,
      playing: !round || id in round.turns,
    })),
    round: round && {
      number: round.number,
      total: state.deck.length,
      suddenDeath: state.suddenDeath !== null,
      prompt: promptFor(round.answerId, settings),
      ...(settings.mode === "letters" && { claims: round.claims ?? [] }),
      endsAt: round.endsAt,
    },
    myTurn: round?.turns[playerId] ?? null,
    reveal:
      round && phase === "reveal"
        ? {
            countryId: settings.mode === "letters" ? null : round.answerId,
            answers: answersFor(round.answerId, settings),
            endsAt: state.revealEndsAt,
            results: Object.entries(round.turns).map(([id, { points, correct, wrong }]) => ({
              playerId: id,
              points,
              correct,
              wrong,
            })),
          }
        : null,
    champions: state.champions,
    serverNow: now,
  };
}

const answersFor = (question: string, { mode, continents }: Settings): string[] =>
  mode === "letters" ? countriesWith(question, continents).map((c) => c.id) : [question];

function promptFor(question: string, settings: Settings): RoundView["prompt"] {
  switch (settings.mode) {
    case "find":
      return { mode: "find", name: countryName(question) };
    case "name":
      return { mode: "name", countryId: question };
    case "letters":
      return { mode: "letters", letter: question, total: answersFor(question, settings).length };
  }
}

/** The name without invisible characters, or null if it is empty or too long. */
export function cleanName(input: string): string | null {
  const name = input
    .toWellFormed()
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/gu, "")
    .trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) && [...name].length <= MAX_NAME_LENGTH ? name : null;
}

interface Outcome {
  changed: boolean;
  error?: ErrorCode;
  result?: Step["result"];
}
const CHANGED: Outcome = { changed: true };
const UNCHANGED: Outcome = { changed: false };
const refuse = (error: ErrorCode): Outcome => ({ changed: false, error });

/** Changes `state` in place. The caller drops it when `changed` is false. */
function handle(state: RoomState, event: RoomEvent, ctx: Context): Outcome {
  if (event.type === "tick") return isRoundComplete(state, ctx.now) ? CHANGED : UNCHANGED;
  if (event.type === "join") return join(state, event, ctx);

  const player = state.players.find((p) => p.id === event.playerId);
  if (!player) return UNCHANGED;
  const running = isRunning(state);

  switch (event.type) {
    case "disconnect":
      if (!player.connected) return UNCHANGED;
      player.connected = false;
      player.disconnectedAt = ctx.now;
      return CHANGED;

    case "leave":
      removePlayers(state, (p) => p === player);
      return CHANGED;

    case "settings": {
      if (player.id !== state.hostId) return refuse("not-host");
      if (running) return refuse("game-in-progress");
      const settings = parseSettings(event.settings);
      if (!settings) return refuse("bad-message");
      state.settings = settings;
      return CHANGED;
    }

    case "start":
      if (player.id !== state.hostId) return refuse("not-host");
      if (running) return refuse("game-in-progress");
      if (state.players.filter((p) => p.connected).length < MIN_PLAYERS) return refuse("need-players");
      startGame(state, ctx);
      return CHANGED;

    case "guess":
    case "skip": {
      const { round, settings } = state;
      const turn = round?.turns[player.id];
      if (state.phase !== "playing" || !round || !turn || event.round !== round.number) return UNCHANGED;
      if (event.type === "skip") {
        if (turn.done) return UNCHANGED;
        round.turns[player.id] = endTurn(turn);
        return CHANGED;
      }
      let guess = applyGuess(turn, round.answerId, event.value, settings);
      const guessId = guess.result === "ignored" ? undefined : resolveGuess(event.value, settings);
      if (settings.mode === "letters" && guess.result === "correct") {
        const claims = (round.claims ??= []);
        if (claims.some((c) => c.countryId === guessId)) guess = { turn, result: "taken" };
        else claims.push({ countryId: guessId!, playerId: player.id, name: player.name, color: player.color });
      }
      round.turns[player.id] = guess.turn;
      // Nothing is left to name.
      if (round.claims?.length === answersFor(round.answerId, settings).length)
        for (const [id, t] of Object.entries(round.turns)) round.turns[id] = endTurn(t);
      return {
        changed: guess.turn !== turn,
        result: { type: "result", round: round.number, result: guess.result, ...(guessId && { guessId }) },
      };
    }
  }
}

function join(state: RoomState, event: Extract<RoomEvent, { type: "join" }>, ctx: Context): Outcome {
  const { token, newId } = event;
  if (token.length < TOKEN_LENGTH.min || token.length > TOKEN_LENGTH.max) return refuse("bad-message");

  const seat = state.players.find((p) => p.token === token);
  if (seat) {
    if (seat.connected) return UNCHANGED;
    seat.connected = true;
    seat.disconnectedAt = null;
    if (state.paused) advance(state, ctx);
    return CHANGED;
  }

  const name = cleanName(event.name);
  if (!name) return refuse("bad-name");
  if (isRunning(state)) return refuse("game-in-progress");
  if (state.players.length >= MAX_PLAYERS) removePlayers(state, (p) => !p.connected);
  if (state.players.length >= MAX_PLAYERS) return refuse("room-full");

  const colors = new Set(state.players.map((p) => p.color));
  let color = 0;
  while (colors.has(color)) color++;
  state.players.push({ id: newId, token, name: freeName(state, name), color, score: 0, connected: true, disconnectedAt: null });
  return CHANGED;
}

function freeName(state: RoomState, name: string): string {
  const key = (n: string) => n.normalize("NFKC").toLowerCase();
  const taken = new Set(state.players.map((p) => key(p.name)));
  let free = name;
  for (let n = 2; taken.has(key(free)); n++) {
    const suffix = ` ${n}`;
    free = [...name].slice(0, MAX_NAME_LENGTH - suffix.length).join("").trimEnd() + suffix;
  }
  return free;
}

function removePlayers(state: RoomState, gone: (p: Player) => boolean): void {
  const ids = new Set(state.players.filter(gone).map((p) => p.id));
  state.players = state.players.filter((p) => !ids.has(p.id));
  state.champions = state.champions.filter((id) => !ids.has(id));
  for (const id of ids) delete state.round?.turns[id];
  if (state.suddenDeath) {
    state.suddenDeath.contenders = state.suddenDeath.contenders.filter((id) => !ids.has(id));
  }
}

/** Runs after every change: picks the host and ends a round that nobody has to wait for. */
function settle(state: RoomState, ctx: Context): void {
  const connected = state.players.filter((p) => p.connected);
  if (!connected.some((p) => p.id === state.hostId)) state.hostId = connected[0]?.id ?? null;
  state.emptySince = connected.length > 0 ? null : (state.emptySince ?? ctx.now);

  if (state.players.length === 0) {
    // Everybody left for good. The link still works until the room is deleted.
    Object.assign(state, { ...createRoom(state.code, state.emptySince ?? ctx.now), settings: state.settings });
  } else if (state.phase === "playing" && state.round) {
    const contenders = state.suddenDeath?.contenders;
    if (contenders?.length === 1) return finish(state, contenders);
    if (isRoundComplete(state, ctx.now)) startReveal(state, ctx);
  }
}

/**
 * When the round may end early: Infinity while a connected player is still guessing, a time while
 * it only waits for players who may come back, and 0 when everybody is done.
 */
function roundWaitsUntil(state: RoomState): number {
  const { turns } = state.round!;
  const unfinished = state.players.filter((p) => turns[p.id]?.done === false);
  if (unfinished.length === 0) return 0;
  if (unfinished.some((p) => p.connected)) return Infinity;
  // If all players of the round lost their connection, they have until the deadline to return.
  if (!state.players.some((p) => p.connected && p.id in turns)) return Infinity;
  return Math.max(...unfinished.map((p) => (p.disconnectedAt ?? 0) + RETURN_MS));
}

const isRoundComplete = (state: RoomState, now: number): boolean =>
  state.phase === "playing" && state.round !== null && now >= roundWaitsUntil(state);

const isRunning = (state: RoomState): boolean => state.phase === "playing" || state.phase === "reveal";

const isPhaseOver = (state: RoomState, now: number): boolean =>
  (state.phase === "playing" && state.round !== null && now >= state.round.endsAt) ||
  (state.phase === "reveal" && !state.paused && now >= state.revealEndsAt);

function resolveGuess(value: string, settings: Settings): string | undefined {
  if (settings.mode !== "find") return findCountryByName(value);
  return countriesIn(settings.continents).find((c) => c.id === value)?.id;
}

function startGame(state: RoomState, ctx: Context): void {
  removePlayers(state, (p) => !p.connected && ctx.now >= (p.disconnectedAt ?? 0) + KEEP_SEAT_MS);
  for (const p of state.players) p.score = 0;
  state.champions = [];
  state.suddenDeath = null;
  state.deck = buildDeck(state.settings, ctx.random);
  state.used = [...state.deck];
  startRound(state, 1, state.deck[0]!, state.players.map((p) => p.id), ctx);
}

function startRound(state: RoomState, number: number, answerId: string, playerIds: string[], ctx: Context): void {
  state.phase = "playing";
  state.paused = false;
  state.round = {
    number,
    answerId,
    endsAt: ctx.now + roundMs(state.settings, state.suddenDeath !== null) + (number === 1 ? MAP_MS : 0),
    turns: Object.fromEntries(playerIds.map((id) => [id, newTurn()])),
  };
}

function startReveal(state: RoomState, ctx: Context): void {
  const { turns } = state.round!;
  for (const [id, turn] of Object.entries(turns)) turns[id] = endTurn(turn);
  if (!state.suddenDeath) for (const p of state.players) p.score += turns[p.id]?.points ?? 0;
  state.phase = "reveal";
  state.revealEndsAt = ctx.now + revealMs(state.settings.mode);
}

/** After the reveal: the next round, sudden death, or the end. */
function advance(state: RoomState, ctx: Context): void {
  const { number, turns } = state.round!;
  const sudden = state.suddenDeath;
  const next = state.deck[number];
  if (!sudden && next) return startRound(state, number + 1, next, state.players.map((p) => p.id), ctx);

  // Sudden death compares its last round only, unless all contenders have left.
  const compared = sudden?.contenders.length
    ? sudden.contenders.map((id) => [id, turns[id]?.points ?? 0])
    : state.players.map((p) => [p.id, p.score]);
  const best = leaders(Object.fromEntries(compared));
  const count = sudden?.count ?? 0;
  if (best.length === 1 || count >= MAX_SUDDEN_DEATH_ROUNDS) return finish(state, best);

  state.suddenDeath = { count: count + 1, contenders: best };
  startRound(state, number + 1, drawUnused(state, ctx), best, ctx);
}

function drawUnused(state: RoomState, ctx: Context): string {
  const all = questionsFor(state.settings);
  let free = all.filter((id) => !state.used.includes(id));
  if (free.length === 0) {
    state.used = [state.round!.answerId];
    free = all.filter((id) => !state.used.includes(id));
  }
  const id = shuffle(free, ctx.random)[0]!;
  state.used.push(id);
  return id;
}

function finish(state: RoomState, champions: string[]): void {
  state.phase = "finished";
  state.champions = champions;
  state.round = null;
  state.suddenDeath = null;
  state.paused = false;
}
