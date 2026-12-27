import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { Feedback } from "./feedback";
import { NameInput } from "./NameInput";

afterEach(cleanup);

const sent: string[] = [];
const view = (feedback: Feedback | null, online = true) => (
  <NameInput
    roundKey={1} active label="Guess a country" placeholder="" idleText="" feedback={feedback}
    onGuess={(text) => online && sent.push(text) > 0}
  />
);
const reply = (seq: number, result: Feedback["result"]): Feedback => ({ seq, result, triesLeft: 3, points: 0 });
const input = () => screen.getByRole<HTMLInputElement>("textbox");
const write = (value: string) => fireEvent.change(input(), { target: { value } });

it("keeps what the player types while the answer to the last guess is on its way", () => {
  const { rerender } = render(view(null));
  write("Togo");
  fireEvent.submit(input());
  expect(input().value).toBe("");
  write("Tha");
  rerender(view(reply(1, "correct")));
  expect(input().value).toBe("Tha");
  write("Tailand");
  fireEvent.submit(input());
  write("Ton");
  rerender(view(reply(2, "unknown")));
  expect(input().value).toBe("Ton");
});

it("brings back a misspelled name, and keeps a guess that could not be sent", () => {
  const { rerender } = render(view(null));
  write("Tailand");
  fireEvent.submit(input());
  rerender(view(reply(1, "unknown")));
  expect(input().value).toBe("Tailand");
  rerender(view(reply(1, "unknown"), false));
  write("Thailand");
  fireEvent.submit(input());
  expect(input().value).toBe("Thailand");
});
