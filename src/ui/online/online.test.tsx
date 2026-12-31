import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ErrorCode } from "../../shared/protocol";
import type { Settings } from "../../shared/rules";
import { saveNickname, takeSeat } from "../storage";
import { map, openApp, pick, roundLabel, setUpBrowser } from "../testing.test-support";
import { SKIP_GUARD_MS } from "../game/GameScreen";
import { finalRanking, winText } from "./EndScreen";
import { FakeRoom, fakeSocketClass, type FakeRoomOptions } from "./fakeRoom.test-support";

vi.mock("../../map/WorldMap", async () => ({ default: (await import("../testing.test-support")).FakeMap }));
setUpBrowser();

const europe: Settings = { mode: "find", continents: ["Europe"], rounds: 10 };
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const player = (id: string) => document.querySelector<HTMLElement>(`[data-player="${id}"]`)!;

/** Skip does nothing right after a round starts. */
const waitForSkip = () => new Promise((done) => setTimeout(done, SKIP_GUARD_MS + 50));

/** Opens a room this tab already has a seat in. */
async function enter(options: FakeRoomOptions = {}) {
  const room = new FakeRoom({ settings: europe, ...options });
  const Socket = fakeSocketClass(room);
  vi.stubGlobal("WebSocket", Socket);
  const seat = takeSeat(room.code, "Ana");
  const app = openApp(`/room/${room.code}`);
  await waitFor(() => expect(room.tokens).toHaveLength(1));
  const play = (step: () => void) => act(step);
  return { room, Socket, seat, app, play };
}

describe("getting into a room", () => {
  it("creates a room, after asking for a nickname", async () => {
    const room = new FakeRoom({ code: "WXYZ" });
    vi.stubGlobal("WebSocket", fakeSocketClass(room));
    openApp("/");
    fireEvent.click(button("Create room"));
    expect(screen.getByRole("alert").textContent).toMatch(/nickname/);
    fireEvent.change(screen.getByLabelText("Nickname"), { target: { value: "Ana" } });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "WXYZ" }, { status: 201 })));
    fireEvent.click(button("Create room"));
    expect(await screen.findByLabelText("W X Y Z")).toBeTruthy();
    expect(location.pathname).toBe("/room/WXYZ");
    expect(room.received[0]).toMatchObject({ type: "join", name: "Ana" });
  });

  it("fills in the code from a share link", async () => {
    const room = new FakeRoom();
    vi.stubGlobal("WebSocket", fakeSocketClass(room));
    openApp("/room/abcd");
    expect(screen.getByLabelText<HTMLInputElement>("Room code").value).toBe("ABCD");
    fireEvent.change(screen.getByLabelText("Nickname"), { target: { value: "Ana" } });
    fireEvent.click(button("Join room"));
    expect(await screen.findByLabelText("A B C D")).toBeTruthy();
  });

  it("joins with a typed code and refuses a bad one", async () => {
    const room = new FakeRoom();
    vi.stubGlobal("WebSocket", fakeSocketClass(room));
    saveNickname("Ana");
    openApp("/join");
    fireEvent.change(screen.getByLabelText("Room code"), { target: { value: "abc" } });
    fireEvent.click(button("Join room"));
    expect(screen.getByRole("alert").textContent).toMatch(/4 letters/);
    fireEvent.change(screen.getByLabelText("Room code"), { target: { value: "https://x.test/room/abcd" } });
    fireEvent.click(button("Join room"));
    expect(await screen.findByLabelText("A B C D")).toBeTruthy();
  });

  it.each<[ErrorCode, RegExp]>([
    ["room-not-found", /There is no room ABCD/],
    ["room-full", /is full/],
    ["game-in-progress", /already started/],
    ["bad-name", /nickname does not work/],
  ])("explains %s and does not reconnect", async (code, text) => {
    const { Socket } = await enter({ refuse: code });
    expect((await screen.findByRole("alert")).textContent).toMatch(text);
    expect(screen.getByLabelText<HTMLInputElement>("Room code").value).toBe("ABCD");
    await act(() => new Promise((done) => setTimeout(done, 700)));
    expect(Socket.urls).toHaveLength(1);
    expect(sessionStorage).toHaveLength(0);
  });
});

describe("lobby", () => {
  it("lets the host change settings and start with two players", async () => {
    const { room, play } = await enter({ others: [] });
    expect(button("Start game").disabled).toBe(true);
    expect(screen.getByText("You need at least 2 connected players.")).toBeTruthy();
    play(() => {
      room.players.push({ id: "p1", name: "Ben", color: 1, score: 0, connected: true, isHost: false, done: false, playing: true });
      room.send();
    });
    fireEvent.click(screen.getByRole("radio", { name: /Name it/ }));
    expect(room.settings.mode).toBe("name");
    fireEvent.click(screen.getByRole("checkbox", { name: "Europe" }));
    expect(button("Start game").disabled).toBe(true);
    expect(room.settings.continents).toEqual(["Europe"]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Asia" }));
    expect(room.settings.continents).toEqual(["Asia"]);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "30 s" }).checked).toBe(true);
    expect(screen.queryByRole("radio", { name: "No limit" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "10 s" }));
    expect(room.settings.seconds).toBe(10);
    fireEvent.click(button("Start game"));
    expect(roundLabel()).toBe("Round 1/10");
    expect(screen.getByRole("timer").getAttribute("aria-label")).toBe("10 seconds left");
  });

  it("shows a guest the settings read-only", async () => {
    await enter({ youAreHost: false });
    expect(await screen.findByText("Waiting for the host to start.")).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button", { name: "Start game" })).toBeNull();
    expect(screen.getByText("Europe")).toBeTruthy();
  });

  it("copies the link, or shows it when the clipboard is blocked", async () => {
    await enter();
    const writeText = vi.fn(async (_: string) => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    fireEvent.click(button("Copy link"));
    expect(await screen.findByRole("button", { name: "Link copied" })).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/room/ABCD`);
    writeText.mockRejectedValueOnce(new Error("blocked"));
    fireEvent.click(button("Link copied"));
    expect((await screen.findByLabelText<HTMLInputElement>(/Copy this link/)).value).toMatch(/\/room\/ABCD$/);
  });

  it("gives up the seat when going back", async () => {
    const { room } = await enter();
    fireEvent.click(await screen.findByRole("button", { name: "Leave room" }));
    expect(screen.getByRole("button", { name: "Play solo" })).toBeTruthy();
    expect(room.received.at(-1)).toEqual({ type: "leave" });
    expect(sessionStorage).toHaveLength(0);
  });
});

describe("online game", () => {
  const deck = ["FRA", "DEU", "ESP", "ITA"];

  it("plays through the reveal, sudden death, and the end", async () => {
    const { room, play } = await enter({
      deck, rounds: 2, clockOffset: 3_600_000,
      others: [{ name: "Ben", points: [3, 2, 0] }, { name: "Cleo", points: [1, 0] }],
    });
    fireEvent.click(button("Start game"));
    expect(screen.getByTestId("prompt").textContent).toBe("France");
    expect(screen.getByRole("timer").getAttribute("aria-label")).toBe("30 seconds left");

    // Right at once, while the others still play.
    pick("FRA");
    expect(screen.getByText("Correct! 3 points")).toBeTruthy();
    expect(screen.getByText("Waiting for others")).toBeTruthy();
    expect(map.props).toMatchObject({ marks: { FRA: "correct" }, focusId: undefined, showNames: false, onPick: undefined });
    play(() => room.othersPlay());
    expect(map.props).toMatchObject({ focusId: "FRA", showNames: true });
    expect(screen.getByText("Next in 5")).toBeTruthy();
    expect(player("p1").textContent).toContain("+3");
    expect(player("p2").textContent).toContain("+1");

    // Out of tries: the answer stays secret until the reveal.
    play(() => room.next());
    expect(roundLabel()).toBe("Round 2/2");
    pick("FRA");
    expect(screen.getByText("That's France. 2 tries left")).toBeTruthy();
    pick("DEU");
    expect(screen.getByText("Correct! 2 points")).toBeTruthy();
    play(() => room.othersPlay());

    // 5 and 5: sudden death without Cleo.
    play(() => room.next());
    expect(screen.getByText("Sudden death!").parentElement!.textContent).toContain("Still in: you and Ben");
    expect(player("p2").textContent).toContain("watching");
    pick("ESP");
    play(() => room.othersPlay());
    play(() => room.next());
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
    expect(screen.getByText("Won in sudden death.")).toBeTruthy();
    const rows = within(screen.getByRole("list")).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual(["1AnaYou5 points", "2Ben5 points", "3Cleo1 points"]);
    fireEvent.click(button("Change settings"));
    expect(screen.getByRole("radio", { name: /Find it/ })).toBeTruthy();
    fireEvent.click(button("Back to results"));
    fireEvent.click(button("Rematch"));
    expect(roundLabel()).toBe("Round 1/2");
  });

  it("does not give the answer away before the reveal", async () => {
    const { room, play } = await enter({ deck, rounds: 4 });
    fireEvent.click(button("Start game"));
    for (const id of ["DEU", "ESP", "ITA"]) pick(id);
    expect(screen.getByText("That's Italy. No tries left")).toBeTruthy();
    expect(screen.getByText("Waiting for others")).toBeTruthy();
    expect(map.props.marks).toEqual({ DEU: "wrong", ESP: "wrong", ITA: "wrong" });
    expect(map.props).toMatchObject({ focusId: undefined, showNames: false, onPick: undefined });
    play(() => room.timeUp());
    expect(map.props.marks!.FRA).toBe("missed");
    expect(screen.getByText("That's Italy. Here is France")).toBeTruthy();
  });

  it("name mode highlights the country and keeps the name secret after a skip", async () => {
    const { room, play } = await enter({ deck, rounds: 4, settings: { ...europe, mode: "name" } });
    fireEvent.click(button("Start game"));
    expect(map.props).toMatchObject({ focusId: "FRA", marks: { FRA: "highlight" } });
    await waitForSkip();
    fireEvent.click(button("Skip"));
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("");
    expect(document.body.textContent).not.toContain("France");
    play(() => room.othersPlay());
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("France");
    expect(screen.getByText("This is France")).toBeTruthy();
  });

  it("list mode is a race: shows who took which country", async () => {
    const { room, play } = await enter({ settings: { mode: "letters", continents: ["Asia"], rounds: 3 }, deck: ["T", "I", "S"] });
    play(() => room.start());
    const write = (text: string) => {
      fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
      fireEvent.submit(screen.getByRole("textbox"));
    };
    const taken = () => within(screen.getByRole("list", { name: /taken so far/ })).getAllByRole("listitem").map((li) => li.textContent);
    play(() => room.otherClaims("p1", "THA"));
    expect(taken()).toEqual(["ThailandBen"]);
    write("Thailand");
    expect(screen.getByText("Thailand already taken by Ben")).toBeTruthy();
    write("Taiwan");
    expect(taken()).toEqual(["TaiwanYou", "ThailandBen"]);
    expect(map.props).toMatchObject({
      marks: { THA: "correct", TWN: "correct" }, owners: { THA: "var(--player-1)", TWN: "var(--player-0)" }, showNames: false,
    });
    expect(screen.queryByText("Tajikistan")).toBeNull();
    play(() => room.timeUp());
    expect(within(screen.getByRole("list", { name: /All countries/ })).getAllByRole("listitem")).toHaveLength(6);
    expect(map.props.marks!.TJK).toBe("missed");
  });

  it("lets a player who is out watch sudden death", async () => {
    const { room, play } = await enter({
      deck, rounds: 1, youAreHost: false, others: [{ name: "Ben", points: [3, 1] }, { name: "Cleo", points: [3, 1] }],
    });
    play(() => room.start());
    pick("DEU");
    play(() => room.othersPlay());
    play(() => room.timeUp());
    play(() => room.next());
    expect(screen.getByText(/You are watching/).textContent).toContain("Still in: Ben and Cleo");
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
    expect(map.props.onPick).toBeUndefined();
    play(() => room.finish(["p1", "p2"]));
    expect(screen.getByRole("heading", { name: "Ben and Cleo share the win!" })).toBeTruthy();
    expect(screen.getByText(/Waiting for the host/)).toBeTruthy();
  });

  it("removes old feedback after a skip", async () => {
    await enter({ deck, rounds: 4 });
    fireEvent.click(button("Start game"));
    pick("DEU");
    expect(screen.getByText("That's Germany. 2 tries left")).toBeTruthy();
    await waitForSkip();
    fireEvent.click(button("Skip"));
    expect(screen.queryByText(/That's Germany/)).toBeNull();
  });

  it("asks before leaving", async () => {
    const { room } = await enter({ deck });
    fireEvent.click(button("Start game"));
    fireEvent.click(button("Leave game"));
    expect(room.you).toBeTruthy();
    fireEvent.click(button("Leave"));
    expect(screen.getByRole("button", { name: "Play solo" })).toBeTruthy();
    expect(room.you).toBeUndefined();
  });
});

describe("connection", () => {
  it("reconnects with the same token and keeps the game on the screen", async () => {
    const { room, Socket, seat, play } = await enter({ deck: ["FRA"] });
    fireEvent.click(button("Start game"));
    play(() => room.drop());
    expect(screen.getByText("Reconnecting...")).toBeTruthy();
    expect(map.props.onPick).toBeUndefined();
    await waitFor(() => expect(screen.queryByText("Reconnecting...")).toBeNull(), { timeout: 2000 });
    expect(room.tokens).toEqual([seat.token, seat.token]);
    expect(Socket.urls[1]).toMatch(/^ws:\/\/.*\/api\/rooms\/ABCD\/ws$/);
    expect(map.props.onPick).toBeTruthy();
  });

  describe("a lost answer", () => {
    const list: Settings = { mode: "letters", continents: ["Asia"], rounds: 3 };
    const write = (text: string) => {
      fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
      fireEvent.submit(screen.getByRole("textbox"));
    };
    /** The connection dies, the player acts, and the client notices and reconnects. */
    async function lose(options: FakeRoomOptions, way: "in" | "out", act1: () => void, meanwhile = (_: FakeRoom) => {}) {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { room, play } = await enter(options);
      play(() => room.start());
      await act(() => vi.advanceTimersByTimeAsync(SKIP_GUARD_MS + 50));
      room.loses = way;
      act1();
      await act(() => vi.advanceTimersByTimeAsync(4_900));
      expect(screen.queryByText("Reconnecting...")).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(screen.getByText("Reconnecting...")).toBeTruthy();
      room.loses = null;
      meanwhile(room);
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      expect(room.tokens).toHaveLength(2);
      return room;
    }

    it("is sent again, in order", async () => {
      const room = await lose({ settings: list, deck: ["T"] }, "in", () => {
        write("Thailand");
        write("Taiwan");
      });
      expect(room.received.flatMap((m) => (m.type === "guess" ? [m.value] : []))).toEqual(["Thailand", "Taiwan"]);
      expect(screen.getByText("Taiwan! 2 found")).toBeTruthy();
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(room.received.filter((m) => m.type === "guess")).toHaveLength(2);
    });

    it("comes too late when another player was faster", async () => {
      await lose({ settings: list, deck: ["T"] }, "in", () => write("Thailand"), (room) => room.otherClaims("p1", "THA"));
      expect(screen.getByText("Thailand already taken by Ben")).toBeTruthy();
    });

    it("counts once when only the reply was lost", async () => {
      const room = await lose({ settings: list, deck: ["T"] }, "out", () => write("Thailand"));
      expect(room.received.filter((m) => m.type === "guess")).toHaveLength(2);
      expect(screen.getByText("Thailand! 1 found")).toBeTruthy();
      expect(room.view().round!.claims).toHaveLength(1);
    });

    it("does not cost a second try", async () => {
      await lose({ deck: ["FRA"] }, "out", () => pick("ESP"));
      expect(screen.getByText("That's Spain. 2 tries left")).toBeTruthy();
    });

    it("also works for Done", async () => {
      const room = await lose({ settings: list, deck: ["T"] }, "in", () => fireEvent.click(button("Done")));
      expect(room.received.some((m) => m.type === "skip")).toBe(true);
      expect(screen.getByText("Waiting for others")).toBeTruthy();
    });

    it("is not sent in a later round", async () => {
      const room = await lose({ settings: list, deck: ["T", "I"] }, "in", () => write("Thailand"), (r) => {
        r.timeUp();
        r.next();
      });
      expect(roundLabel()).toBe("Round 2/2");
      expect(room.received.some((m) => m.type === "guess")).toBe(false);
    });
  });

  it("rejoins by itself after a reload", async () => {
    const { room, app, seat } = await enter();
    app.unmount();
    openApp("/room/ABCD");
    expect(await screen.findByLabelText("A B C D")).toBeTruthy();
    expect(room.received.some((m) => m.type === "leave")).toBe(false);
    expect(room.tokens).toEqual([seat.token, seat.token]);
  });

  it("stops when the room is opened in another tab", async () => {
    const { room, Socket, play } = await enter();
    play(() => room.drop(4001));
    expect(screen.getByRole("heading", { name: "Open in another tab" })).toBeTruthy();
    await act(() => new Promise((done) => setTimeout(done, 700)));
    expect(Socket.urls).toHaveLength(1);
    fireEvent.click(button("Play here instead"));
    expect(await screen.findByLabelText("A B C D")).toBeTruthy();
  });

  it("pings, and reconnects when no answer comes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { room } = await enter();
    await act(() => vi.advanceTimersByTimeAsync(51_000));
    expect(room.pings).toBe(2);
    expect(screen.queryByText("Reconnecting...")).toBeNull();
    room.answerPings = false;
    await act(() => vi.advanceTimersByTimeAsync(34_200));
    expect(screen.getByText("Reconnecting...")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(room.tokens).toHaveLength(2);
  });
});

it("checks the connection quickly when the tab comes back", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { room } = await enter();
  room.answerPings = false;
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await act(() => vi.advanceTimersByTimeAsync(3_100));
  expect(screen.getByText("Reconnecting...")).toBeTruthy();
});

describe("final ranking", () => {
  const base = { score: 5, connected: true, isHost: false, done: true, playing: true };
  const players = ["Ana", "Ben", "Cleo"].map((name, color) => ({ ...base, id: name, name, color }));
  it("puts champions first and says how they won", () => {
    const view = { players, champions: ["Cleo"], you: "Ana" };
    expect(finalRanking(view).map((p) => [p.name, p.rank])).toEqual([["Cleo", 1], ["Ana", 2], ["Ben", 2]]);
    expect(winText(view)).toEqual({ title: "Cleo wins!", detail: "Won in sudden death." });
    expect(winText({ ...view, champions: ["Ana", "Ben"] }).title).toBe("You and Ben share the win!");
    const clear = [{ ...players[0]!, score: 9 }, players[1]!];
    expect(winText({ players: clear, champions: ["Ana"], you: "Ben" })).toEqual({ title: "Ana wins!", detail: "" });
  });
});
