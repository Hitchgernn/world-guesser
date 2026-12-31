import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Feedback } from "../game/feedback";
import { loadSound } from "../storage";
import { SoundButton } from "./SoundButton";
import * as sound from "./sound";
import { useGameSounds, type GameMoment } from "./useGameSounds";

const play = vi.spyOn(sound, "play");
beforeEach(() => void play.mockReset());
afterEach(cleanup);

const start: GameMoment = { roundKey: 1, suddenDeath: false, feedback: null, ended: false, points: 0 };
const said = (seq: number, result: Feedback["result"]): Feedback => ({ seq, result, triesLeft: 2, points: 0 });
function game(first = start) {
  const { rerender } = renderHook(useGameSounds, { initialProps: first });
  let now = first;
  /** The sounds this change makes. */
  return (change: Partial<GameMoment>) => {
    play.mockClear();
    rerender((now = { ...now, ...change }));
    return play.mock.calls.map(([name, number]) => (number === undefined ? name : `${name} ${number}`));
  };
}

it("climbs with a streak, which a mistake ends", () => {
  const next = game();
  expect(play.mock.calls).toEqual([["round"]]);
  expect(next({ feedback: said(1, "correct"), ended: true, points: 3 })).toEqual(["correct 0"]);
  expect(next({ roundKey: 2, feedback: null, ended: false, points: 0 })).toEqual(["round"]);
  expect(next({ feedback: said(2, "correct"), ended: true, points: 3 })).toEqual(["correct 1"]);
  expect(next({ roundKey: 3, feedback: null, ended: false, points: 0 })).toEqual(["round"]);
  expect(next({ feedback: said(3, "wrong") })).toEqual(["wrong"]);
  expect(next({})).toEqual([]);
  expect(next({ feedback: said(4, "wrong"), ended: true })).toEqual(["miss"]);
  expect(next({ roundKey: 4, feedback: said(5, "correct"), ended: false })).toEqual(["round", "correct 0"]);
});

it("lets players hear their rivals, but not their own claim twice", () => {
  const claim = (playerId: string, countryId: string) => ({ playerId, countryId, name: playerId, color: 0 });
  const next = game({ ...start, claims: [], you: "a", rivalsDone: 0 });
  expect(next({ claims: [claim("b", "THA")] })).toEqual(["rival"]);
  expect(next({ feedback: said(1, "taken") })).toEqual(["taken"]);
  expect(next({ claims: [claim("b", "THA"), claim("a", "TWN")], feedback: said(2, "correct"), points: 1 })).toEqual(["correct 0"]);
  expect(next({ rivalsDone: 1 })).toEqual(["rivalDone"]);
  expect(next({ rivalsDone: 2, ended: true })).toEqual(["reveal"]);
  expect(next({ roundKey: 2, suddenDeath: true, ended: false, claims: [], rivalsDone: 0 })).toEqual(["sudden"]);
});

it("changes between all sounds, no music, and silence, and remembers it", () => {
  render(<SoundButton />);
  const button = screen.getByRole("button", { name: /Music and sounds on/ });
  for (const [text, level] of [[/music off/, "effects"], [/Sound off/, "off"], [/Music and sounds on/, "all"]] as const) {
    fireEvent.click(button);
    expect(button.getAttribute("aria-label")).toMatch(text);
    expect(loadSound()).toBe(level);
  }
});
