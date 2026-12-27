import type { MapMark } from "../shared/map";
import type { Size, View } from "./frame";
import type { Place } from "./geometry";

/** Radius of the circle around a tiny country, in pixels. */
export const CIRCLE_RADIUS = 11;
/** On phones, circles shrink to at least this where they would cover each other. */
const MIN_RADIUS = 5;
const PHONE_WIDTH = 600;
/** How far from the center a finger may land, if it is not on another country. */
export const TOUCH_RADIUS = 22;

/**
 * A country at least `easy` pixels across is easy to hit, so a click on its land is meant for it,
 * except within `core` pixels of the center of a circle. Fingers are less exact than a mouse.
 */
const MOUSE = { easy: 40, core: 5 };
const FINGER = { easy: 120, core: 9 };

/** Countries below 10,000 km² (100 km square) may get a circle. */
const TINY_SIZE = 10;
/** The circle goes away once the main landmass is about this many pixels across. */
const LARGE_ENOUGH = 14;
/** A marked country of any size gets a circle while it is smaller than this. */
const MARK_VISIBLE = 7;

/** Whether the country needs a circle at zoom scale k. */
export function needsCircle(place: Pick<Place, "size">, k: number, mark?: MapMark): boolean {
  const pixels = place.size * k;
  return (place.size < TINY_SIZE && pixels < LARGE_ENOUGH) || (mark !== undefined && pixels < MARK_VISIBLE);
}

export interface Circle {
  id: string;
  /** Screen position and radius in pixels. */
  x: number;
  y: number;
  r: number;
}

export function circlesAt(
  places: readonly Pick<Place, "id" | "x" | "y">[],
  view: View,
  size: Size,
  marks: Readonly<Record<string, MapMark>>,
): Circle[] {
  const circles = places.map(({ id, x, y }) => ({ id, x: x * view.k + view.x, y: y * view.k + view.y, r: CIRCLE_RADIUS }));
  if (Math.min(size.width, size.height) >= PHONE_WIDTH) return circles;
  return circles.map((c) => {
    if (marks[c.id]) return c;
    let gap = Infinity;
    for (const o of circles) if (o !== c) gap = Math.min(gap, Math.hypot(o.x - c.x, o.y - c.y));
    return { ...c, r: Math.max(MIN_RADIUS, Math.min(CIRCLE_RADIUS, gap / 2)) };
  });
}

/** The point could mean two countries, so the map should zoom in there instead of guessing. */
export const AMBIGUOUS = Symbol("ambiguous");

/**
 * The country meant by a click or tap at a screen point. `shape` is the playable country drawn
 * there, if any, with its size in pixels. Where a circle covers the land of another, small country
 * the player may have meant either one: that is AMBIGUOUS as long as the map can zoom in.
 */
export function pickAt(
  point: { x: number; y: number },
  circles: readonly Circle[],
  shape: { id: string; pixels: number } | undefined,
  touch: boolean,
  canZoom: boolean,
): string | typeof AMBIGUOUS | undefined {
  let nearest: string | undefined;
  let inside = false;
  let distance = Infinity;
  for (const c of circles) {
    const d = Math.hypot(c.x - point.x, c.y - point.y);
    if (d <= c.r + 1) inside = true;
    if (d < distance) {
      distance = d;
      nearest = c.id;
    }
  }
  if (inside && (!shape || shape.id === nearest)) return nearest;
  if (inside && shape) {
    const { easy, core } = touch ? FINGER : MOUSE;
    if (canZoom && shape.pixels < easy) return AMBIGUOUS;
    return distance <= core ? nearest : shape.id;
  }
  if (shape) return shape.id;
  return touch && distance <= TOUCH_RADIUS ? nearest : undefined;
}

/** Vertical offsets for name labels so that none cover each other; undefined where there is no room. */
export function placeLabels(labels: readonly { x: number; y: number; width: number }[]): (number | undefined)[] {
  const height = 20;
  const placed: { x: number; y: number; width: number }[] = [];
  return labels.map(({ x, y, width }) => {
    const free = (dy: number) =>
      placed.every((p) => Math.abs(p.y - y - dy) >= height || Math.abs(p.x - x) >= (p.width + width) / 2 + 4);
    const offset = [26, -26, 46, -46].find(free);
    if (offset !== undefined) placed.push({ x, y: y + offset, width });
    return offset;
  });
}
