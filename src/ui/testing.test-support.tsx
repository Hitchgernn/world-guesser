import { act, cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, vi } from "vitest";
import type { WorldMapProps } from "../shared/map";
import App from "./App";

/** Stands in for the real map: remembers its props. Use with vi.mock in the test file. */
export const map: { props: WorldMapProps } = { props: { continents: [] } };
export function FakeMap(props: WorldMapProps) {
  map.props = props;
  useEffect(() => props.onReady?.(), []);
  return null;
}
/** Clicks a country. Fails when the map is view-only. */
export const pick = (id: string): void => act(() => map.props.onPick!(id));

export function openApp(path: string) {
  history.replaceState(null, "", path);
  act(() => void window.dispatchEvent(new PopStateEvent("popstate")));
  return render(<App />);
}

export function setUpBrowser(): void {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
}

export const roundLabel = () => document.querySelector(".hud-round")?.textContent;
