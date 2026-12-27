import { useEffect, useRef, useSyncExternalStore } from "react";
import { ROOM_CODE_PATTERN } from "../shared/protocol";

/*
 * A tiny router on the History API. Every entry stores its position, so that Back can be
 * undone while a game is running (the player is asked first), and `up` can tell whether
 * the page to return to is simply the previous entry.
 */
interface EntryState {
  index: number;
  from: string | null;
}

const readState = (): EntryState => (history.state as EntryState | null) ?? { index: 0, from: null };

let entry = readState();
let path = location.pathname;
let guard: (() => void) | null = null;
const listeners = new Set<() => void>();

function update(next: EntryState) {
  entry = next;
  path = location.pathname;
  for (const listener of listeners) listener();
}

window.addEventListener("popstate", () => {
  const next = readState();
  const steps = next.index - entry.index;
  if (guard && steps !== 0) {
    history.go(-steps);
    guard();
    return;
  }
  update(next);
});

export const currentPath = (): string => path;

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (options.replace) {
    history.replaceState(entry, "", to);
    update(entry);
  } else {
    const next = { index: entry.index + 1, from: path };
    history.pushState(next, "", to);
    update(next);
  }
}

/** Return to a parent page without piling up history entries. */
export function up(to: string): void {
  guard = null;
  if (entry.from === to) history.back();
  else navigate(to, { replace: true });
}

export function usePath(): string {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, currentPath);
}

/** While active, Back stays on the page and calls `onAttempt` instead. */
export function useLeaveGuard(active: boolean, onAttempt: () => void): void {
  const latest = useRef(onAttempt);
  useEffect(() => {
    latest.current = onAttempt;
  });
  useEffect(() => {
    if (!active) return;
    const mine = () => latest.current();
    guard = mine;
    return () => {
      if (guard === mine) guard = null;
    };
  }, [active]);
}

export type Route =
  | { page: "home" }
  | { page: "solo"; playing: boolean }
  | { page: "join" }
  | { page: "room"; code: string };

export function parseRoute(pathname: string): Route {
  const [first = "", second = ""] = pathname.split("/").filter(Boolean);
  if (first === "solo") return { page: "solo", playing: second === "play" };
  if (first === "join") return { page: "join" };
  if (first === "room") {
    const code = second.toUpperCase();
    return ROOM_CODE_PATTERN.test(code) ? { page: "room", code } : { page: "join" };
  }
  return { page: "home" };
}
