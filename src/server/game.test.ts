import { beforeEach, describe, expect, it } from "vitest";
import { COUNTRIES, countriesIn, countryName } from "../shared/countries";
import { countriesWith, LETTERS_REVEAL_MS, MAX_SUDDEN_DEATH_ROUNDS, REVEAL_MS, type Settings } from "../shared/rules";
import {
  cleanName,
  createRoom,
  EMPTY_ROOM_MS,
  isAbandoned,
  KEEP_SEAT_MS,
  MAP_MS,
  nextDeadline,
  RETURN_MS,
  step,
  viewFor,
  type RoomEvent,
  type RoomState,
} from "./game";

const ROUND_MS = 30_000;
const LETTERS_ROUND_MS = 60_000;

const token = (id: string) => `token-of-player-${id}`;
const EUROPE: Settings = { mode: "find", continents: ["Europe"], rounds: 10 };

let now: number;
let state: RoomState;
beforeEach(() => {
  now = 1_000_000;
  state = createRoom("ABCD", now);
});

function send(event: RoomEvent) {
  const out = step(state, event, { now, random: Math.random });
  state = out.state;
  return out;
}
const join = (id: string, name = id) => send({ type: "join", name, token: token(id), newId: id });
const joinAll = (...ids: string[]) => ids.forEach((id) => join(id));
const disconnect = (playerId: string) => send({ type: "disconnect", playerId });
const leave = (playerId: string) => send({ type: "leave", playerId });
const configure = (playerId: string, settings: unknown) => send({ type: "settings", playerId, settings });
const start = (playerId = "a") => send({ type: "start", playerId });
const guess = (playerId: string, value: string, round = state.round!.number) =>
  send({ type: "guess", playerId, round, value });
const skip = (playerId: string, round = state.round!.number) => send({ type: "skip", playerId, round });
const wait = (ms: number) => {
  now += ms;
  return send({ type: "tick" });
};

const player = (id: string) => state.players.find((p) => p.id === id)!;
const view = (id: string) => viewFor(state, id, now);
const seen = (id: string, by = id) => view(by).players.find((p) => p.id === id)!;
const wrongIds = () => countriesIn(state.settings.continents).map((c) => c.id).filter((id) => id !== state.round!.answerId);

/** Ends the player's turn with 0 to 3 points. */
function score(id: string, points: number) {
  if (points === 0) return skip(id);
  for (const wrong of wrongIds().slice(0, 3 - points)) guess(id, wrong);
  return guess(id, state.round!.answerId);
}
/** Plays one round and its reveal. */
function round(points: Record<string, number>) {
  for (const [id, p] of Object.entries(points)) score(id, p);
  expect(state.phase).toBe("reveal");
  wait(REVEAL_MS);
}
/** Plays the 10 normal rounds; only the first one gives points. */
function normalGame(points: Record<string, number>) {
  start();
  round(points);
  const zero = Object.fromEntries(Object.keys(points).map((id) => [id, 0]));
  for (let i = 1; i < 10; i++) round(zero);
}

describe("names", () => {
  it("removes control and invisible characters and spaces around", () => {
    expect(cleanName("  A\u0000n\nn\u202e ")).toBe("Ann");
    expect(cleanName("Zoë 🦊")).toBe("Zoë 🦊");
  });
  it.each(["", "   ", "\u0007", "\u200b\u200d", "x".repeat(17)])("refuses %j", (name) => {
    expect(cleanName(name)).toBeNull();
    expect(join("a", name).error).toBe("bad-name");
    expect(state.players).toEqual([]);
  });
  it("numbers names that are taken, within the limit", () => {
    join("a", "Ann");
    join("b", "ann");
    join("c", "Ann");
    join("d", "x".repeat(16));
    join("e", "x".repeat(16));
    expect(state.players.map((p) => p.name)).toEqual(["Ann", "ann 2", "Ann 3", "x".repeat(16), `${"x".repeat(14)} 2`]);
  });
});

describe("joining", () => {
  it("makes the first player host and gives unique colors", () => {
    joinAll("a", "b", "c", "d", "e", "f", "g", "h");
    expect(new Set(state.players.map((p) => p.color)).size).toBe(8);
    expect(view("b").players.filter((p) => p.isHost).map((p) => p.id)).toEqual(["a"]);
  });
  it("reuses the color of a player who left", () => {
    joinAll("a", "b", "c");
    leave("b");
    join("d");
    expect(player("d").color).toBe(1);
  });
  it("refuses bad tokens", () => {
    for (const bad of ["short", "x".repeat(101)]) {
      expect(send({ type: "join", name: "A", token: bad, newId: "a" }).error).toBe("bad-message");
    }
  });
  it("is full with 8 connected players, but drops disconnected ones", () => {
    joinAll("a", "b", "c", "d", "e", "f", "g", "h");
    expect(join("i").error).toBe("room-full");
    disconnect("c");
    expect(join("i").error).toBeUndefined();
    expect(state.players.map((p) => p.id)).toEqual(["a", "b", "d", "e", "f", "g", "h", "i"]);
  });
  it("gives the same seat back for the same token, also in a game", () => {
    joinAll("a", "b", "c");
    start();
    score("b", 2);
    disconnect("b");
    expect(player("b").connected).toBe(false);
    send({ type: "join", name: "Other", token: token("b"), newId: "new" });
    expect(state.players).toHaveLength(3);
    expect(player("b")).toMatchObject({ name: "b", connected: true });
    expect(view("b").myTurn).toMatchObject({ points: 2, done: true });
  });
  it("refuses new players during a game, but not after it", () => {
    joinAll("a", "b");
    normalGame({ a: 3, b: 0 });
    expect(join("c").error).toBeUndefined();
    start();
    expect(join("d").error).toBe("game-in-progress");
    skip("a"), skip("b"), skip("c");
    expect(state.phase).toBe("reveal");
    expect(join("d").error).toBe("game-in-progress");
  });
});

describe("host", () => {
  it("passes on when the host disconnects or leaves, and does not come back", () => {
    joinAll("a", "b", "c");
    disconnect("a");
    expect(state.hostId).toBe("b");
    join("a");
    expect(state.hostId).toBe("b");
    leave("b");
    expect(state.hostId).toBe("a");
  });
  it("goes to the next one to return when nobody is connected", () => {
    joinAll("a", "b", "c");
    ["a", "b", "c"].forEach(disconnect);
    expect(state.hostId).toBeNull();
    join("c");
    join("a");
    expect(state.hostId).toBe("c");
  });
  it("alone may change settings and start", () => {
    joinAll("a", "b");
    expect(configure("b", EUROPE).error).toBe("not-host");
    expect(start("b").error).toBe("not-host");
    expect(configure("a", { mode: "x" }).error).toBe("bad-message");
    expect(configure("a", EUROPE).error).toBeUndefined();
    expect(state.settings).toEqual(EUROPE);
  });
  it("cannot change settings or start during a game", () => {
    joinAll("a", "b");
    start();
    const before = state;
    expect(configure("a", EUROPE).error).toBe("game-in-progress");
    expect(start().error).toBe("game-in-progress");
    expect(state).toBe(before);
  });
});

describe("starting", () => {
  it("needs 2 connected players", () => {
    joinAll("a", "b");
    disconnect("b");
    expect(start().error).toBe("need-players");
    expect(state.players).toHaveLength(2);
  });
  it("keeps the seat of a player who just lost the connection, without waiting for them each round", () => {
    joinAll("a", "b", "c");
    disconnect("c");
    wait(KEEP_SEAT_MS - 1);
    start();
    expect(state.players.map((p) => p.id)).toEqual(["a", "b", "c"]);
    skip("a");
    skip("b");
    expect(state.phase).toBe("reveal");
    expect(join("c").error).toBeUndefined();
  });
  it("drops players who are gone for long and goes to round 1", () => {
    joinAll("a", "b", "c");
    disconnect("b");
    wait(KEEP_SEAT_MS);
    configure("a", EUROPE);
    start();
    expect(state.players.map((p) => p.id)).toEqual(["a", "c"]);
    expect(view("a")).toMatchObject({
      phase: "playing",
      round: { number: 1, total: 10, suddenDeath: false, endsAt: now + ROUND_MS + MAP_MS },
      myTurn: { wrong: [], done: false },
      reveal: null,
    });
  });
});

describe("rounds", () => {
  beforeEach(() => {
    joinAll("a", "b", "c");
    configure("a", EUROPE);
    start();
  });

  it("gives 3, 2, and 1 points, shown only from the reveal on", () => {
    score("a", 3);
    score("b", 1);
    expect(view("c").players.map((p) => [p.score, p.done])).toEqual([[0, true], [0, true], [0, false]]);
    expect(view("a").myTurn).toMatchObject({ correct: true, points: 3 });
    score("c", 2);
    expect(state.phase).toBe("reveal");
    expect(view("c").players.map((p) => p.score)).toEqual([3, 1, 2]);
    expect(view("c").reveal).toMatchObject({
      countryId: state.round!.answerId,
      endsAt: now + REVEAL_MS,
      results: [{ playerId: "a", points: 3 }, { playerId: "b", points: 1 }, { playerId: "c", points: 2 }],
    });
  });

  it("answers each guess with its result", () => {
    const [first, second, third] = wrongIds() as [string, string, string];
    expect(guess("a", first).result).toEqual({ type: "result", round: 1, result: "wrong", guessId: first });
    expect(guess("a", first).result).toMatchObject({ result: "repeat", guessId: first });
    expect(guess("a", "BRA").result).toEqual({ type: "result", round: 1, result: "unknown" });
    guess("a", second);
    expect(guess("a", third).result?.result).toBe("wrong");
    expect(view("a").myTurn).toEqual({ wrong: [first, second, third], done: true, correct: false, points: 0 });
    expect(guess("a", state.round!.answerId).result).toEqual({ type: "result", round: 1, result: "ignored" });
  });

  it("drops guesses for another round, and those after the deadline", () => {
    const answer = state.round!.answerId;
    expect(guess("a", answer, 2).result).toBeUndefined();
    expect(skip("a", 0).state.round!.turns.a!.done).toBe(false);
    now += ROUND_MS + MAP_MS;
    expect(guess("a", answer).result).toBeUndefined();
    expect(state.phase).toBe("reveal");
    expect(player("a").score).toBe(0);
  });

  it("ends at the deadline, not before, and a second tick does nothing", () => {
    score("a", 3);
    wait(ROUND_MS + MAP_MS - 1);
    expect(state.phase).toBe("playing");
    wait(1);
    expect(state.phase).toBe("reveal");
    expect(view("b").myTurn).toEqual({ wrong: [], done: true, correct: false, points: 0 });
    const before = state;
    expect(wait(0).state).toBe(before);
    wait(REVEAL_MS);
    expect(state.round!.number).toBe(2);
    expect(player("a").score).toBe(3);
  });

  it("shows the full reveal after a late alarm", () => {
    wait(ROUND_MS * 3);
    expect(state.phase).toBe("reveal");
    expect(state.revealEndsAt).toBe(now + REVEAL_MS);
  });

  it("does not wait for players who are gone", () => {
    skip("a");
    disconnect("b");
    expect(state.phase).toBe("playing");
    leave("c");
    expect(state.phase).toBe("playing");
    expect(nextDeadline(state)).toBe(now + RETURN_MS);
    wait(RETURN_MS - 1);
    expect(state.phase).toBe("playing");
    wait(1);
    expect(state.phase).toBe("reveal");
    expect(view("a").reveal!.results.map((r) => r.playerId)).toEqual(["a", "b"]);
  });

  it("lets a player reload the page while the others are done", () => {
    disconnect("b");
    skip("a");
    skip("c");
    wait(1000);
    join("b");
    wait(RETURN_MS);
    expect(state.phase).toBe("playing");
    expect(nextDeadline(state)).toBe(state.round!.endsAt);
    score("b", 3);
    expect(view("b")).toMatchObject({ phase: "reveal", myTurn: { points: 3 } });
  });

  it("goes on with one player", () => {
    leave("a");
    leave("c");
    expect(state.phase).toBe("playing");
    expect(state.hostId).toBe("b");
    round({ b: 3 });
    for (let i = 2; i <= 10; i++) round({ b: 0 });
    expect(state).toMatchObject({ phase: "finished", champions: ["b"] });
  });

  it("goes back to an empty lobby when all leave", () => {
    ["a", "b", "c"].forEach(leave);
    expect(state).toMatchObject({ phase: "lobby", players: [], round: null, emptySince: now });
    expect(join("d").error).toBeUndefined();
    expect(state.hostId).toBe("d");
  });

  it("never asks a country twice", () => {
    const asked = new Set<string>();
    for (let i = 1; i <= 10; i++) {
      asked.add(state.round!.answerId);
      round({ a: i === 1 ? 1 : 0, b: 0, c: 0 });
    }
    expect(asked.size).toBe(10);
    expect(state.phase).toBe("finished");
  });

  it("does not leak the answer, tokens, or others' results before the reveal", () => {
    const answer = state.round!.answerId;
    score("a", 3);
    for (const id of ["a", "b"]) {
      const { round, ...rest } = view(id);
      expect(round!.prompt).toEqual({ mode: "find", name: countryName(answer) });
      expect(JSON.stringify(rest)).not.toContain(answer);
      expect(JSON.stringify(view(id))).not.toContain("token");
    }
    expect(JSON.stringify(view("b"))).not.toMatch(/"correct":true|"points":3|"score":3/);
  });
});

it("highlights the country in name mode and accepts typed names", () => {
  joinAll("a", "b");
  configure("a", { ...EUROPE, mode: "name" });
  start();
  const answer = state.round!.answerId;
  expect(view("a").round!.prompt).toEqual({ mode: "name", countryId: answer });
  expect(guess("a", "Nowhere").result).toEqual({ type: "result", round: 1, result: "unknown" });
  expect(guess("a", "brazil").result).toMatchObject({ result: "wrong", guessId: "BRA" });
  expect(guess("a", ` ${countryName(answer).toUpperCase()} `).result).toMatchObject({ result: "correct", guessId: answer });
});

it("asks every country with 'all' rounds", () => {
  joinAll("a", "b");
  configure("a", { ...EUROPE, rounds: "all" });
  start();
  expect(view("a").round!.total).toBe(COUNTRIES.filter((c) => c.continent === "Europe").length);
});

describe("after the game", () => {
  beforeEach(() => {
    joinAll("a", "b", "c");
    normalGame({ a: 1, b: 3, c: 0 });
  });

  it("has the highest score as champion", () => {
    expect(view("a")).toMatchObject({ phase: "finished", champions: ["b"], round: null, myTurn: null, reveal: null });
    expect(view("a").players.map((p) => p.score)).toEqual([1, 3, 0]);
    expect(nextDeadline(state)).toBeNull();
  });
  it("stays finished when settings change", () => {
    configure("a", EUROPE);
    expect(state).toMatchObject({ phase: "finished", champions: ["b"], settings: EUROPE });
  });
  it("starts a rematch at round 1 without scores", () => {
    start();
    expect(state).toMatchObject({ phase: "playing", champions: [], round: { number: 1 } });
    expect(state.players.map((p) => p.score)).toEqual([0, 0, 0]);
  });
  it("forgets a champion who leaves", () => {
    leave("b");
    expect(state.champions).toEqual([]);
  });
});

describe("sudden death", () => {
  beforeEach(() => joinAll("a", "b", "c"));

  it("is played by the tied players only", () => {
    normalGame({ a: 3, b: 3, c: 1 });
    expect(view("c")).toMatchObject({ phase: "playing", myTurn: null, round: { number: 11, total: 10, suddenDeath: true } });
    expect(view("c").players.map((p) => p.playing)).toEqual([true, true, false]);
    expect(guess("c", state.round!.answerId).result).toBeUndefined();
    score("a", 2);
    score("b", 3);
    expect(view("c").reveal!.results.map((r) => r.playerId)).toEqual(["a", "b"]);
    wait(REVEAL_MS);
    expect(state).toMatchObject({ phase: "finished", champions: ["b"] });
    expect(state.players.map((p) => p.score)).toEqual([3, 3, 1]);
  });

  it("also decides a game where all have 0 points", () => {
    normalGame({ a: 0, b: 0, c: 0 });
    expect(state.suddenDeath).toEqual({ count: 1, contenders: ["a", "b", "c"] });
  });

  it("drops those below the best, and compares only the last round", () => {
    normalGame({ a: 3, b: 3, c: 3 });
    round({ a: 3, b: 3, c: 2 });
    expect(state.suddenDeath).toEqual({ count: 2, contenders: ["a", "b"] });
    expect(seen("c", "a").playing).toBe(false);
    round({ a: 0, b: 1 });
    expect(state.champions).toEqual(["b"]);
  });

  it("shares the win after the last round", () => {
    normalGame({ a: 3, b: 3, c: 0 });
    for (let i = 1; i <= MAX_SUDDEN_DEATH_ROUNDS; i++) {
      expect(state.round!.number).toBe(10 + i);
      round({ a: 2, b: 2 });
    }
    expect(state).toMatchObject({ phase: "finished", champions: ["a", "b"] });
  });

  it("can still be won in the last round", () => {
    normalGame({ a: 3, b: 3, c: 0 });
    for (let i = 1; i < MAX_SUDDEN_DEATH_ROUNDS; i++) round({ a: 0, b: 0 });
    round({ a: 1, b: 0 });
    expect(state.champions).toEqual(["a"]);
  });

  it("ends when only one contender has not left", () => {
    normalGame({ a: 3, b: 3, c: 0 });
    leave("a");
    expect(state).toMatchObject({ phase: "finished", champions: ["b"], round: null });
  });

  it("goes on when one of three contenders leaves", () => {
    normalGame({ a: 3, b: 3, c: 3 });
    leave("a");
    expect(state.phase).toBe("playing");
    round({ b: 0, c: 3 });
    expect(state.champions).toEqual(["c"]);
  });

  it("ignores contenders who leave during the reveal", () => {
    normalGame({ a: 3, b: 3, c: 0 });
    score("a", 3);
    score("b", 0);
    leave("a");
    expect(state.phase).toBe("reveal");
    wait(REVEAL_MS);
    expect(state.champions).toEqual(["b"]);
  });

  it("falls back to the scores when all contenders leave during the reveal", () => {
    normalGame({ a: 3, b: 3, c: 0 });
    score("a", 3);
    score("b", 0);
    leave("a");
    leave("b");
    wait(REVEAL_MS);
    expect(state.champions).toEqual(["c"]);
  });

  it("counts a disconnected contender as 0 points", () => {
    normalGame({ a: 3, b: 3, c: 0 });
    disconnect("a");
    score("b", 1);
    wait(RETURN_MS);
    wait(REVEAL_MS);
    expect(state.champions).toEqual(["b"]);
  });

  it("asks unused countries, then reshuffles without repeating the last one", () => {
    configure("a", { mode: "find", continents: ["South America"], rounds: "all" });
    start();
    const total = state.deck.length;
    let last = "";
    for (let i = 0; i < total; i++) {
      last = state.round!.answerId;
      round({ a: 0, b: 0, c: 0 });
    }
    for (let i = 0; i < MAX_SUDDEN_DEATH_ROUNDS; i++) {
      expect(state.round!.answerId).not.toBe(last);
      last = state.round!.answerId;
      round({ a: 0, b: 0, c: 0 });
    }
    expect(state.champions).toEqual(["a", "b", "c"]);

    configure("a", { mode: "find", continents: ["South America"], rounds: 10 });
    start();
    for (let i = 0; i < 10; i++) round({ a: 0, b: 0, c: 0 });
    expect(state.deck).not.toContain(state.round!.answerId);
  });
});

describe("an empty room", () => {
  beforeEach(() => {
    joinAll("a", "b");
    start();
  });

  it("finishes the round, then pauses, and resumes with a fresh round", () => {
    score("a", 3);
    disconnect("a");
    disconnect("b");
    expect(state.phase).toBe("playing");
    wait(ROUND_MS + MAP_MS);
    expect(state.phase).toBe("reveal");
    wait(REVEAL_MS);
    expect(state).toMatchObject({ paused: true, round: { number: 1 } });
    wait(60_000);
    expect(state.round!.number).toBe(1);
    join("b");
    expect(view("b")).toMatchObject({ phase: "playing", round: { number: 2, endsAt: now + ROUND_MS } });
    expect(state).toMatchObject({ paused: false, hostId: "b" });
    expect(player("a").score).toBe(3);
  });

  it("goes on with the same round for a player who returns in time", () => {
    disconnect("a");
    disconnect("b");
    wait(5_000);
    join("a");
    expect(state).toMatchObject({ phase: "playing", round: { number: 1, endsAt: now - 5_000 + ROUND_MS + MAP_MS } });
  });

  it("is abandoned 10 minutes after the last player went", () => {
    const left = now;
    disconnect("a");
    disconnect("b");
    wait(ROUND_MS + MAP_MS);
    wait(REVEAL_MS);
    expect(nextDeadline(state)).toBe(left + EMPTY_ROOM_MS);
    expect(isAbandoned(state, left + EMPTY_ROOM_MS - 1)).toBe(false);
    expect(isAbandoned(state, left + EMPTY_ROOM_MS)).toBe(true);
    join("a");
    expect(isAbandoned(state, left + EMPTY_ROOM_MS)).toBe(false);
  });

  it("is abandoned when nobody ever joined", () => {
    const fresh = createRoom("ABCD", now);
    expect(nextDeadline(fresh)).toBe(now + EMPTY_ROOM_MS);
  });
});

describe("letters mode", () => {
  const names = () => countriesWith(state.round!.answerId, state.settings.continents).map((c) => c.name);
  beforeEach(() => {
    joinAll("a", "b", "c");
    configure("a", { mode: "letters", continents: ["Asia", "Africa"], rounds: 3 });
    start();
  });

  it("gives a country to the first who names it, and shows that to everybody at once", () => {
    // Not a random letter: with only two countries the round would end early.
    state.round!.answerId = "S";
    expect(state.round!.endsAt).toBe(now + LETTERS_ROUND_MS + MAP_MS);
    const [first, second] = names() as [string, string];
    expect(guess("a", first).result).toMatchObject({ result: "correct" });
    const taken = state;
    expect(guess("b", first).result).toMatchObject({ result: "taken", guessId: view("c").round!.claims![0]!.countryId });
    expect(state).toBe(taken);
    expect(guess("a", first).result).toMatchObject({ result: "repeat" });
    guess("b", second);
    for (const id of ["a", "b", "c"]) {
      expect(view(id).round!.claims).toMatchObject([
        { playerId: "a", name: "a", color: 0 }, { playerId: "b", name: "b", color: 1 },
      ]);
      expect(view(id).players.map((p) => p.score)).toEqual([1, 1, 0]);
      expect(view(id).reveal).toBeNull();
    }
    wait(LETTERS_ROUND_MS + MAP_MS);
    const { reveal, players } = view("c");
    expect(reveal).toMatchObject({ countryId: null, endsAt: now + LETTERS_REVEAL_MS });
    expect(reveal!.answers).toHaveLength(names().length);
    expect(players.map((p) => p.score)).toEqual([1, 1, 0]);
  });

  it("ends the round when everything is taken, also by a player who has left", () => {
    const [first, ...rest] = names() as [string, ...string[]];
    guess("b", first);
    leave("b");
    expect(guess("a", first).result).toMatchObject({ result: "taken" });
    rest.forEach((name, i) => {
      expect(state.phase).toBe("playing");
      guess(i % 2 ? "a" : "c", name);
    });
    expect(state.phase).toBe("reveal");
    expect(view("a").round!.claims![0]).toMatchObject({ name: "b" });
  });

  it("uses the time the host has chosen, but at most 30 seconds for a tiebreak", () => {
    for (const id of ["a", "b", "c"]) leave(id);
    joinAll("a", "b");
    configure("a", { mode: "letters", continents: ["Asia"], rounds: 3, seconds: 120 });
    start();
    for (let i = 1; i <= 3; i++) {
      const time = 120_000 + (i === 1 ? MAP_MS : 0);
      expect(state.round!.endsAt).toBe(now + time);
      wait(time - 1);
      expect(state.phase).toBe("playing");
      wait(1);
      expect(state.phase).toBe("reveal");
      wait(LETTERS_REVEAL_MS);
    }
    expect(state.suddenDeath).not.toBeNull();
    expect(state.round!.endsAt).toBe(now + 30_000);
  });

  it("settles a tie with a short race on a new letter", () => {
    const asked = new Set<string>();
    for (let i = 1; i <= 3; i++) {
      asked.add(state.round!.answerId);
      const [first, second] = names() as [string, string];
      guess("a", first);
      guess("b", second);
      for (const id of ["a", "b", "c"]) if (state.phase === "playing") skip(id);
      expect(state.phase).toBe("reveal");
      wait(LETTERS_REVEAL_MS);
    }
    expect(state.suddenDeath?.contenders).toEqual(["a", "b"]);
    expect(asked).not.toContain(state.round!.answerId);
    expect(state.round!.endsAt).toBe(now + ROUND_MS);
    guess("b", names()[0]!);
    expect(view("c").players.map((p) => p.score)).toEqual([3, 3, 0]);
    wait(ROUND_MS);
    wait(LETTERS_REVEAL_MS);
    expect(state).toMatchObject({ phase: "finished", champions: ["b"] });
  });
});
