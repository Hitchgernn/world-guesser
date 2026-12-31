import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { countryName, countriesIn, COUNTRIES } from "../../shared/countries";
import type { Settings } from "../../shared/rules";
import { loadBest, saveBest, saveSoloSettings } from "../storage";
import { map, openApp, pick, roundLabel, setUpBrowser } from "../testing.test-support";
import { currentQuestion, currentTurn, soloReducer, startSolo, summarize, type SoloState } from "./solo";

vi.mock("../../map/WorldMap", async () => ({ default: (await import("../testing.test-support")).FakeMap }));
setUpBrowser();

const south: Settings = { mode: "find", continents: ["South America"], rounds: 10 };
const others = (answer: string) => countriesIn(["South America"]).map((c) => c.id).filter((id) => id !== answer);
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const type = (value: string) => {
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value } });
  fireEvent.submit(input);
};

describe("soloReducer", () => {
  const guess = (state: SoloState, value: string) => soloReducer(state, { type: "guess", value });

  it("counts tries, points, and missed countries", () => {
    let state = startSolo(south);
    expect(state.deck).toHaveLength(10);
    const [a, b] = others(currentQuestion(state));
    state = guess(guess(state, a!), a!);
    expect(state.feedback).toMatchObject({ result: "repeat", triesLeft: 2 });
    state = guess(guess(state, b!), currentQuestion(state));
    expect(state).toMatchObject({ phase: "answer", feedback: { result: "correct", points: 1 } });
    state = soloReducer(state, { type: "next" });
    const skipped = currentQuestion(state);
    state = soloReducer(state, { type: "skip" });
    expect(currentTurn(state)).toMatchObject({ done: true, points: 0 });
    expect(summarize(state)).toEqual({ score: 1, max: 30, firstTry: 0, missed: [skipped] });
  });

  it("only goes on when the turn is over, and ends after the last country", () => {
    let state = startSolo(south);
    expect(soloReducer(state, { type: "next" })).toBe(state);
    for (let i = 0; i < 10; i++) {
      state = guess(state, currentQuestion(state));
      expect(guess(state, "BRA")).toBe(state);
      state = soloReducer(state, { type: "next" });
    }
    expect(state.phase).toBe("finished");
    expect(summarize(state)).toEqual({ score: 30, max: 30, firstTry: 10, missed: [] });
  });
});

it("keeps the best score per mode, continents, and rounds", () => {
  expect(loadBest(south)).toBeNull();
  saveBest(south, 12);
  saveBest(south, 7);
  expect(loadBest(south)).toBe(12);
  expect(loadBest({ ...south, mode: "name" })).toBeNull();
  expect(loadBest({ ...south, rounds: "all" })).toBeNull();
  const two: Settings = { ...south, continents: ["Asia", "Europe"] };
  saveBest(two, 3);
  expect(loadBest({ ...two, continents: ["Europe", "Asia"] })).toBe(3);
});

describe("settings", () => {
  it("needs a continent and shows the real number of countries", () => {
    openApp("/solo");
    fireEvent.click(screen.getByRole("checkbox", { name: "All" }));
    expect(screen.getByText("Choose at least one continent.")).toBeTruthy();
    expect(button("Start game").disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "South America" }));
    fireEvent.click(screen.getByRole("radio", { name: "25" }));
    expect(screen.getByText(/Only 12 countries here/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "All 12" })).toBeTruthy();
    fireEvent.click(button("Start game"));
    expect(roundLabel()).toBe("Round 1/12");
  });
});

describe("solo game", () => {
  const start = (settings: Settings) => {
    saveSoloSettings(settings);
    openApp("/solo");
    fireEvent.click(button("Start game"));
  };
  const asked = () => COUNTRIES.find((c) => c.name === screen.getByTestId("prompt").textContent)!.id;

  it("find mode: feedback, answer, and the final score", () => {
    vi.useFakeTimers();
    start(south);
    const first = asked();
    expect(map.props).toMatchObject({ focusId: undefined, showNames: false, marks: {} });
    const [a, b, c] = others(first);
    pick(a!);
    expect(screen.getByText(`That's ${countryName(a!)}. 2 tries left`)).toBeTruthy();
    expect(map.props.marks).toEqual({ [a!]: "wrong" });
    pick(a!);
    expect(screen.getByText(/Already tried/)).toBeTruthy();
    pick(b!);
    expect(map.props.focusId).toBeUndefined();
    pick(c!);
    expect(map.props).toMatchObject({ focusId: first, showNames: true, onPick: undefined });
    expect(map.props.marks![first]).toBe("missed");
    act(() => vi.advanceTimersByTime(5000));
    expect(roundLabel()).toBe("Round 1/10");
    fireEvent.keyDown(document.body, { key: "Enter" });

    for (let i = 2; i <= 10; i++) {
      expect(roundLabel()).toBe(`Round ${i}/10`);
      pick(asked());
      expect(screen.getByText("Correct! 3 points")).toBeTruthy();
      act(() => vi.advanceTimersByTime(2000));
    }
    expect(screen.getByText("27")).toBeTruthy();
    expect(screen.getByText("out of 30 points")).toBeTruthy();
    expect(screen.getByText("9 of 10")).toBeTruthy();
    expect(screen.getByText("New best score!")).toBeTruthy();
    expect(within(screen.getByRole("list")).getByText(countryName(first))).toBeTruthy();
    expect(loadBest(south)).toBe(27);
    fireEvent.click(button("Play again"));
    expect(roundLabel()).toBe("Round 1/10");
  });

  it("name mode: typing, spelling, and Enter for the next country", () => {
    start({ ...south, mode: "name" });
    const answer = map.props.focusId!;
    expect(map.props.marks).toEqual({ [answer]: "highlight" });
    expect(map.props.onPick).toBeUndefined();
    const input = screen.getByRole<HTMLInputElement>("textbox");
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("autocomplete")).toBe("off");
    expect(input.getAttribute("autocorrect")).toBe("off");
    expect(input.getAttribute("spellcheck")).toBe("false");

    type("Brazli");
    expect(screen.getByText("Not a country name, check the spelling. No try used")).toBeTruthy();
    expect(input.value).toBe("Brazli");
    expect(document.querySelector(".hud-worth")?.textContent).toBe("Worth 3 points");
    type("United States");
    expect(screen.getByText("That's the United States. 2 tries left")).toBeTruthy();
    expect(input.value).toBe("");
    expect(map.props.marks!.USA).toBe("wrong");
    type(countryName(answer));
    expect(screen.getByText("Correct! 2 points")).toBeTruthy();
    expect(input.value).toBe(countryName(answer));
    expect(map.props.marks![answer]).toBe("correct");
    fireEvent.submit(input);
    expect(roundLabel()).toBe("Round 2/10");
    expect(input.value).toBe("");
  });

  it("ends the round when the chosen time is up", () => {
    vi.useFakeTimers();
    start({ ...south, seconds: 10 });
    act(() => void vi.advanceTimersByTime(9_900));
    expect(screen.getByRole("timer").getAttribute("aria-label")).toBe("1 seconds left");
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.queryByRole("timer")).toBeNull();
    fireEvent.click(button("Next"));
    expect(roundLabel()).toBe("Round 2/10");
    expect(screen.getByRole("timer").getAttribute("aria-label")).toBe("10 seconds left");
  });

  it("list mode: finds countries, then shows the missed ones", async () => {
    start({ mode: "letters", continents: ["South America"], rounds: 3 });
    const letter = screen.getByTestId("letter").textContent!;
    const [first, ...rest] = COUNTRIES.filter((c) => c.continent === "South America" && c.name.startsWith(letter));
    type("Germany");
    expect(screen.getByText("Germany starts with G")).toBeTruthy();
    type(first!.name);
    expect(screen.getByText(`${first!.name}! 1 found`)).toBeTruthy();
    expect(map.props).toMatchObject({ marks: { [first!.id]: "correct" }, showNames: false, onPick: undefined });
    expect(screen.queryByText(rest[0]!.name)).toBeNull();
    await new Promise((done) => setTimeout(done, 450));
    fireEvent.click(button("Done"));
    expect(screen.getByText(rest[0]!.name)).toBeTruthy();
    expect(map.props.marks![rest[0]!.id]).toBe("missed");
    fireEvent.click(button("Next"));
    expect(roundLabel()).toBe("Round 2/3");
  });

  it("does not skip the next country on a double click on Next", () => {
    vi.useFakeTimers();
    start(south);
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.click(button("Skip"));
    fireEvent.click(button("Next"));
    fireEvent.click(button("Skip"));
    expect(roundLabel()).toBe("Round 2/10");
    expect(button("Skip")).toBeTruthy();
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.click(button("Skip"));
    expect(button("Next")).toBeTruthy();
  });

  it("asks before leaving, also with Back", async () => {
    start(south);
    act(() => history.back());
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep playing" }));
    expect(roundLabel()).toBe("Round 1/10");
    await vi.waitFor(() => expect(location.pathname).toBe("/solo/play"));
    fireEvent.click(button("Leave game"));
    fireEvent.click(button("Leave"));
    expect(await screen.findByRole("heading", { name: "Play solo" })).toBeTruthy();
    expect(location.pathname).toBe("/solo");
  });
});
