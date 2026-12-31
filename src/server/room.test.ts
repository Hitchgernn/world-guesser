import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countriesIn, countryName, COUNTRIES } from "../shared/countries";
import { ROOM_CODE_PATTERN, type ClientMessage, type RoomView, type ServerMessage } from "../shared/protocol";
import { countriesWith, REVEAL_MS } from "../shared/rules";
import { EMPTY_ROOM_MS, MAP_MS, RETURN_MS } from "./game";
import { IDLE_CHECK_MS, MAX_WAITING_SOCKETS, SILENT_MS, type Room } from "./room";

const ROUND_MS = 30_000;

const ORIGIN = "https://example.com";
const http = (path: string, init?: RequestInit) => exports.default.fetch(new Request(ORIGIN + path, init));
const stubOf = (code: string) => (env.ROOMS as DurableObjectNamespace<Room>).getByName(code);
const tokenOf = (name: string) => `secret-token-of-${name}`;

/** The Worker runs in the same isolate as the tests, so it sees this clock too. */
let skipped = 0;
const realNow = Date.now.bind(Date);
beforeEach(() => {
  skipped = 0;
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + skipped);
});
const clients: Client[] = [];
afterEach(() => {
  for (const c of clients.splice(0)) c.ws.close();
  vi.restoreAllMocks();
});

async function createRoom(): Promise<string> {
  const response = await http("/api/rooms", { method: "POST" });
  expect(response.status).toBe(201);
  return (await response.json<{ code: string }>()).code;
}

/** Moves the clock and runs the alarm that is due then. */
async function pass(code: string, ms: number) {
  skipped += ms;
  expect(await runDurableObjectAlarm(stubOf(code))).toBe(true);
}

class Client {
  readonly raw: string[] = [];
  closed: { code: number } | null = null;

  constructor(readonly ws: WebSocket) {
    ws.addEventListener("message", (e) => {
      this.raw.push(String(e.data));
    });
    ws.addEventListener("close", (e) => {
      this.closed = { code: e.code };
    });
    ws.accept();
    clients.push(this);
  }
  static async open(code: string, headers: Record<string, string> = {}) {
    const response = await http(`/api/rooms/${code}/ws`, { headers: { Upgrade: "websocket", ...headers } });
    expect(response.status).toBe(101);
    return new Client(response.webSocket!);
  }
  static async join(code: string, name: string) {
    const client = await Client.open(code);
    client.send({ type: "join", name, token: tokenOf(name) });
    await client.until((v) => v.players.some((p) => p.name === name && p.connected));
    return client;
  }
  get messages() {
    return this.raw.filter((r) => r !== "pong").map((r) => JSON.parse(r) as ServerMessage);
  }
  get view(): RoomView {
    const last = this.messages.findLast((m) => m.type === "state");
    if (!last) throw new Error("no state yet");
    return last.view;
  }
  get errors() {
    return this.messages.flatMap((m) => (m.type === "error" ? [m.code] : []));
  }
  get results() {
    return this.messages.filter((m) => m.type === "result");
  }
  send(message: ClientMessage | string) {
    this.ws.send(typeof message === "string" ? message : JSON.stringify(message));
  }
  guess(value: string) {
    this.send({ type: "guess", round: this.view.round!.number, value });
  }
  skip() {
    this.send({ type: "skip", round: this.view.round!.number });
  }
  until(check: (view: RoomView) => boolean) {
    return vi.waitFor(() => expect(check(this.view)).toBe(true), { interval: 5 });
  }
  untilClosed(code: number) {
    return vi.waitFor(() => expect(this.closed?.code).toBe(code), { interval: 5 });
  }
  untilErrors(...codes: string[]) {
    return vi.waitFor(() => expect(this.errors).toEqual(codes), { interval: 5 });
  }
}

/** The find mode prompt has the name, so a test can look up the answer as a player could. */
const answerFor = (view: RoomView) => {
  const prompt = view.round!.prompt;
  if (prompt.mode === "letters") throw new Error("letters have several answers");
  return prompt.mode === "name" ? prompt.countryId : COUNTRIES.find((c) => c.name === prompt.name)!.id;
};

async function startedGame() {
  const code = await createRoom();
  const a = await Client.join(code, "Ann");
  const b = await Client.join(code, "Bob");
  a.send({ type: "start" });
  await Promise.all([a, b].map((c) => c.until((v) => v.phase === "playing")));
  return { code, a, b };
}

const storedKeys = (code: string) =>
  runInDurableObject(stubOf(code), async (_, ctx) => ({
    keys: [...(await ctx.storage.list()).keys()],
    alarm: await ctx.storage.getAlarm(),
  }));
const EMPTY = { keys: [], alarm: null };

describe("HTTP", () => {
  it("creates rooms and tells about them", async () => {
    const code = await createRoom();
    expect(code).toMatch(ROOM_CODE_PATTERN);
    expect(await (await http(`/api/rooms/${code.toLowerCase()}`)).json()).toEqual({
      exists: true,
      phase: "lobby",
      playerCount: 0,
    });
  });
  it("tries another code when one is taken", async () => {
    const taken = await createRoom();
    expect(await stubOf(taken).create(taken)).toBe(false);
  });
  it("does not store anything for unknown rooms", async () => {
    expect(await (await http("/api/rooms/ZZZZ")).json()).toEqual({ exists: false });
    expect(await storedKeys("ZZZZ")).toEqual(EMPTY);
  });
  it.each([
    ["GET", "/api/rooms", 405],
    ["POST", "/api/rooms/ABCD", 405],
    ["POST", "/api/rooms/ABCD/ws", 405],
    ["GET", "/api/rooms/ABCD/ws", 426],
    ["GET", "/api/rooms/ABCO", 404],
    ["GET", "/api/rooms/ABCDE", 404],
    ["GET", "/api/rooms/", 404],
    ["GET", "/api/rooms/ABCD/other", 404],
    ["GET", "/api/rooms/ABCD/ws/more", 404],
    ["GET", "/api/other", 404],
  ])("%s %s gives %i", async (method, path, status) => {
    expect((await http(path, { method })).status).toBe(status);
  });
  it("accepts sockets from the same origin only", async () => {
    const code = await createRoom();
    for (const Origin of ["https://evil.example", "null"]) {
      const headers = { Upgrade: "websocket", Origin };
      expect((await http(`/api/rooms/${code}/ws`, { headers })).status).toBe(403);
    }
    await Client.open(code.toLowerCase(), { Origin: ORIGIN });
  });
});

describe("joining", () => {
  it("refuses unknown rooms and stores nothing", async () => {
    const client = await Client.open("YYYY");
    await client.untilErrors("room-not-found");
    await client.untilClosed(4000);
    expect(await storedKeys("YYYY")).toEqual(EMPTY);
  });
  it("closes with 4000 after a join error", async () => {
    const { code } = await startedGame();
    const late = await Client.open(code);
    late.send({ type: "join", name: "Cid", token: tokenOf("Cid") });
    await late.untilErrors("game-in-progress");
    await late.untilClosed(4000);

    const nameless = await Client.open(await createRoom());
    nameless.send({ type: "join", name: " ", token: tokenOf("x") });
    await nameless.untilErrors("bad-name");
    await nameless.untilClosed(4000);
  });
  it("moves the seat to a second tab with the same token", async () => {
    const code = await createRoom();
    const first = await Client.join(code, "Ann");
    const second = await Client.join(code, "Ann");
    await first.untilClosed(4001);
    await Client.join(code, "Bob");
    await second.until((v) => v.players.length === 2);
    expect(second.view.players[0]).toMatchObject({ name: "Ann", connected: true, isHost: true });
    expect(second.view.you).toBe(first.view.you);
  });
  it("leaves with 1000 and passes the host on", async () => {
    const code = await createRoom();
    const a = await Client.join(code, "Ann");
    const b = await Client.join(code, "Bob");
    a.send({ type: "leave" });
    await a.untilClosed(1000);
    await b.until((v) => v.players.length === 1 && v.players[0]!.isHost);
  });
});

describe("a game", () => {
  it("runs to the end by guesses and alarms", async () => {
    const { code, a, b } = await startedGame();
    a.guess(answerFor(a.view));
    await a.until((v) => v.myTurn!.correct);
    expect(a.results).toEqual([{ type: "result", round: 1, result: "correct", guessId: answerFor(a.view) }]);
    await pass(code, ROUND_MS + MAP_MS);
    await b.until((v) => v.phase === "reveal" && v.players[0]!.score === 3);
    for (let n = 2; n <= 10; n++) {
      await pass(code, REVEAL_MS);
      await Promise.all([a, b].map((c) => c.until((v) => v.phase === "playing" && v.round!.number === n)));
      a.skip();
      b.skip();
      await Promise.all([a, b].map((c) => c.until((v) => v.phase === "reveal")));
    }
    await pass(code, REVEAL_MS);
    await b.until((v) => v.phase === "finished");
    expect(b.view.champions).toEqual([a.view.you]);

    a.send({ type: "start" });
    await b.until((v) => v.phase === "playing" && v.round!.number === 1 && v.players[0]!.score === 0);
  });

  it("does not move on when an alarm comes early", async () => {
    const { code, a } = await startedGame();
    await pass(code, 0);
    expect(a.view.phase).toBe("playing");
    const { alarm } = await storedKeys(code);
    expect(alarm).toBe(a.view.round!.endsAt);
  });

  it("keeps answers, results, and tokens secret", async () => {
    const { code, a, b } = await startedGame();
    const answer = answerFor(a.view);
    const wrong = countriesIn(a.view.settings.continents).find((c) => c.id !== answer)!.id;
    a.guess(wrong);
    a.guess(answer);
    await b.until((v) => v.players[0]!.done);
    const seenByBob = b.raw.join();
    // In quotes, as a room code could contain the three letters.
    const quoted = (id: string) => JSON.stringify(id);
    expect(seenByBob).toContain(JSON.stringify(countryName(answer)));
    expect(seenByBob).not.toContain(quoted(answer));
    expect(seenByBob).not.toContain(quoted(wrong));
    expect(seenByBob).not.toMatch(/"correct":true|"points":[1-9]|"score":[1-9]/);
    expect(b.results).toEqual([]);

    b.skip();
    await b.until((v) => v.phase === "reveal");
    expect(b.view.reveal!.countryId).toBe(answer);
    // Bob's own turn was over before the reveal, so no earlier message may have the answer.
    const beforeReveal = b.messages.filter((m) => m.type !== "state" || m.view.phase === "playing");
    expect(JSON.stringify(beforeReveal)).not.toContain(quoted(answer));

    await pass(code, REVEAL_MS);
    expect([...a.raw, ...b.raw].join()).not.toContain("secret-token");
  });

  it("does not let others notice a wrong guess", async () => {
    const { a, b } = await startedGame();
    const answer = answerFor(a.view);
    const before = b.raw.length;
    a.guess(countriesIn(a.view.settings.continents).find((c) => c.id !== answer)!.id);
    await a.until((v) => v.myTurn!.wrong.length === 1);
    b.send("ping");
    await vi.waitFor(() => expect(b.raw.at(-1)).toBe("pong"), { interval: 5 });
    expect(b.raw).toHaveLength(before + 1);
  });

  it("letters mode: shows a taken country to all, but not a wrong guess", async () => {
    const code = await createRoom();
    const a = await Client.join(code, "Ann");
    const b = await Client.join(code, "Bob");
    a.send({ type: "settings", settings: { mode: "letters", continents: ["Asia"], rounds: 3 } });
    a.send({ type: "start" });
    await b.until((v) => v.phase === "playing");
    const { prompt } = b.view.round!;
    if (prompt.mode !== "letters") throw new Error("wrong mode");
    const [first] = countriesWith(prompt.letter, ["Asia"]);
    // Both at the same moment: exactly one gets it.
    await a.until((v) => v.phase === "playing");
    a.guess(first!.name);
    b.guess(first!.name);
    for (const c of [a, b]) await c.until((v) => v.round!.claims!.length === 1);
    await vi.waitFor(() => expect([...a.results, ...b.results].map((r) => r.result).sort()).toEqual(["correct", "taken"]));
    expect(a.view.round!.claims).toEqual(b.view.round!.claims);

    const before = b.raw.length;
    a.guess("Atlantis");
    await vi.waitFor(() => expect(a.results.at(-1)!.result).toBe("unknown"), { interval: 5 });
    b.send("ping");
    await vi.waitFor(() => expect(b.raw.at(-1)).toBe("pong"), { interval: 5 });
    expect(b.raw).toHaveLength(before + 1);
  });

  it("closes sockets that never join, but not players", async () => {
    const { code, a } = await startedGame();
    const waiting = [];
    for (let i = 0; i <= MAX_WAITING_SOCKETS; i++) waiting.push(await Client.open(code));
    await waiting[0]!.untilClosed(1008);
    expect(waiting.at(-1)!.closed).toBeNull();
    expect(a.closed).toBeNull();
  });

  it("drops a player whose socket went silent", async () => {
    const code = await createRoom();
    const a = await Client.join(code, "Ann");
    skipped += SILENT_MS + 1000;
    const b = await Client.join(code, "Bob");
    await a.untilClosed(1001);
    expect(b.view.players.map((p) => [p.connected, p.isHost])).toEqual([[false, false], [true, true]]);
  });

  it("keeps the score of a player who reconnects", async () => {
    const { code, a, b } = await startedGame();
    b.guess(answerFor(b.view));
    await b.until((v) => v.myTurn!.done);
    b.ws.close();
    await a.until((v) => !v.players[1]!.connected);
    a.skip();
    await a.until((v) => v.phase === "reveal");
    const again = await Client.join(code, "Bob");
    expect(again.view.players[1]).toMatchObject({ id: b.view.you, score: 3, connected: true });
  });

  it("ends the round when the last unfinished player disconnects", async () => {
    const { code, a, b } = await startedGame();
    a.skip();
    await a.until((v) => v.myTurn!.done);
    b.ws.close();
    await a.until((v) => !v.players[1]!.connected);
    await pass(code, RETURN_MS);
    await a.until((v) => v.phase === "reveal");
  });

  it("continues after an eviction", async () => {
    const { code, a, b } = await startedGame();
    a.guess(answerFor(a.view));
    await a.until((v) => v.myTurn!.done);
    await evictDurableObject(stubOf(code));
    b.skip();
    await b.until((v) => v.phase === "reveal");
    expect(b.view.players.map((p) => [p.score, p.connected])).toEqual([[3, true], [0, true]]);
    await evictDurableObject(stubOf(code));
    await pass(code, REVEAL_MS);
    await a.until((v) => v.round?.number === 2 && v.phase === "playing");
  });

  it("notices players whose sockets were lost with the object", async () => {
    const { code } = await startedGame();
    await evictDurableObject(stubOf(code), { webSockets: "close" });
    const again = await Client.join(code, "Bob");
    expect(again.view.players.map((p) => [p.connected, p.isHost])).toEqual([[false, false], [true, true]]);
  });
});

describe("cleanup", () => {
  it("deletes a room nobody joined, also with an idle socket", async () => {
    const code = await createRoom();
    const idle = await Client.open(code);
    await pass(code, EMPTY_ROOM_MS);
    await idle.untilClosed(4000);
    expect(await storedKeys(code)).toEqual(EMPTY);
    expect(await stubOf(code).info()).toEqual({ exists: false });
  });

  it("pauses an empty game, then deletes it", async () => {
    const { code, a, b } = await startedGame();
    a.ws.close();
    b.ws.close();
    const connected = () =>
      runInDurableObject(stubOf(code), (_, ctx) =>
        ctx.storage.kv.get<{ players: { connected: boolean }[] }>("room")!.players.filter((p) => p.connected).length,
      );
    await vi.waitFor(async () => expect(await connected()).toBe(0));
    await pass(code, ROUND_MS + MAP_MS);
    await pass(code, REVEAL_MS);
    expect(await stubOf(code).info()).toEqual({ exists: true, phase: "reveal", playerCount: 2 });
    await pass(code, EMPTY_ROOM_MS);
    expect(await storedKeys(code)).toEqual(EMPTY);
  });

  it("checks a waiting room for lost sockets", async () => {
    const code = await createRoom();
    await Client.join(code, "Ann");
    await evictDurableObject(stubOf(code), { webSockets: "close" });
    await pass(code, IDLE_CHECK_MS);
    await pass(code, EMPTY_ROOM_MS);
    expect(await storedKeys(code)).toEqual(EMPTY);
  });
});

describe("bad input", () => {
  it("answers bad-message and goes on", async () => {
    const code = await createRoom();
    const a = await Client.join(code, "Ann");
    const bad = [
      "{",
      "null",
      "[]",
      "1",
      '{"type":"constructor"}',
      '{"type":"guess","round":"1","value":"DEU"}',
      '{"type":"guess","round":1,"value":{}}',
      '{"type":"skip"}',
      '{"type":"settings","settings":{"mode":"find","continents":"Europe","rounds":10}}',
      JSON.stringify({ type: "guess", round: 1, value: "é".repeat(600) }),
      '{"type":"join","name":"Ann","token":"secret-token-of-Ann"}',
    ];
    for (const message of bad) a.send(message);
    a.ws.send(new Uint8Array([1, 2, 3]));
    await a.untilErrors(...Array(bad.length + 1).fill("bad-message"));
    a.send({ type: "start" });
    await vi.waitFor(() => expect(a.errors.at(-1)).toBe("need-players"));
    expect(a.closed).toBeNull();
  });

  it("wants join first", async () => {
    const client = await Client.open(await createRoom());
    client.send({ type: "start" });
    client.send({ type: "leave" });
    await client.untilErrors("bad-message", "bad-message");
    client.send('{"type":"join","name":5,"token":"x"}');
    await client.untilClosed(4000);
  });

  it("answers ping", async () => {
    const client = await Client.open(await createRoom());
    client.send("ping");
    await vi.waitFor(() => expect(client.raw).toEqual(["pong"]));
  });

  it("closes a socket that floods", async () => {
    const code = await createRoom();
    const a = await Client.join(code, "Ann");
    const b = await Client.join(code, "Bob");
    for (let i = 0; i < 30; i++) a.send("{}");
    await a.untilClosed(1008);
    await b.until((v) => !v.players[0]!.connected && v.players[1]!.isHost);
  });
});
