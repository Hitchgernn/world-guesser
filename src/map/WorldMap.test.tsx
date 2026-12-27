import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const json = JSON.parse(readFileSync("public/world.json", "utf8"));
const fetchMock = vi.fn();

beforeEach(() => {
  vi.resetModules();
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => json });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1440);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(810);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const load = async () => (await import("./WorldMap")).default;
const country = (id: string) => document.querySelector(`[data-country="${id}"]`)!;
const ready = () => waitFor(() => expect(country("FRA")).toBeTruthy(), { timeout: 5000 });

it("marks and picks countries in play, once each, without showing names", async () => {
  const WorldMap = await load();
  const onPick = vi.fn();
  const { container } = render(
    <WorldMap continents={["Europe"]} marks={{ FRA: "wrong", VAT: "highlight" }} onPick={onPick} />,
  );
  await ready();
  expect(country("FRA").getAttribute("data-mark")).toBe("wrong");
  expect(country("VAT").getAttribute("data-mark")).toBe("highlight");
  expect(document.querySelectorAll('[data-country="VAT"]')).toHaveLength(1);
  expect(country("BRA")).toBeNull();
  expect(container.textContent).toBe("");
  fireEvent.click(country("VAT"));
  expect(onPick).toHaveBeenCalledExactlyOnceWith("VAT");
});

it("ignores drags but accepts a slightly moving finger", async () => {
  const WorldMap = await load();
  const onPick = vi.fn();
  render(<WorldMap continents={["Europe"]} onPick={onPick} />);
  await ready();
  const move = (dx: number) => {
    const at = (x: number) => ({
      clientX: x, clientY: 5, pointerId: 1, isPrimary: true, button: 0, pointerType: "touch",
    });
    fireEvent.pointerDown(country("FRA"), at(5));
    fireEvent.pointerMove(country("FRA"), at(5 + dx));
    fireEvent.pointerMove(country("FRA"), at(5));
    fireEvent.pointerUp(country("FRA"), at(5));
  };
  move(60);
  expect(onPick).not.toHaveBeenCalled();
  move(6);
  expect(onPick).toHaveBeenCalledExactlyOnceWith("FRA");
});

it("moves to the focused country and back, and labels marks when names are allowed", async () => {
  const WorldMap = await load();
  const view = () => document.querySelector(".wm-svg > g")!.getAttribute("transform");
  const { rerender } = render(<WorldMap continents={["Europe"]} />);
  await ready();
  const home = view();
  rerender(<WorldMap continents={["Europe"]} focusId="MLT" marks={{ MLT: "missed" }} showNames />);
  expect(view()).not.toBe(home);
  expect(screen.getByText("Malta")).toBeTruthy();
  rerender(<WorldMap continents={["Europe"]} />);
  expect(view()).toBe(home);
});

it("offers a retry after a failed load, then keeps the shapes", async () => {
  const WorldMap = await load();
  fetchMock.mockRejectedValueOnce(new Error("offline"));
  const { unmount } = render(<WorldMap continents={["Europe"]} />);
  expect(screen.getByRole("status")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  await ready();
  unmount();
  render(<WorldMap continents={["Europe"]} />);
  await ready();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
