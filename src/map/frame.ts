import { geoEqualEarth, type GeoProjection } from "d3-geo";
import { CONTINENTS, type Continent } from "../shared/countries";

/** Map units are 10 km, so a zoom scale of 1 means 10 km per pixel. */
const EARTH_RADIUS = 637.1;
/** 1 km per pixel: about the detail the shapes have. */
export const MAX_SCALE = 10;

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Size {
  width: number;
  height: number;
}
/** Screen = map * k + (x, y), the same as a d3-zoom transform. */
export interface View {
  k: number;
  x: number;
  y: number;
}

/** West, south, east, north in degrees. East may pass 180. Overseas parts are left out on purpose. */
const BOUNDS: Record<Continent, readonly [number, number, number, number]> = {
  Africa: [-26, -36, 58, 38],
  Asia: [26, -11, 146, 55],
  Europe: [-25, 34, 50, 71.5],
  "North America": [-168, 7, -52, 74],
  "South America": [-82, -56, -34, 13],
  Oceania: [112, -48, 190, 15],
};
/** Leaves out Antarctica, where there is nothing to guess. */
const WORLD_SOUTH = -57;
const WORLD_NORTH = 83.6;
/** Puts the edge of the world map in the Bering Strait, so Russia and Fiji stay whole. */
const WORLD_CENTER = 11;
const RUSSIA = [27, 190.5] as const;

/** The longitude in the middle of the map. */
export function centerLongitude(continents: readonly Continent[]): number {
  if (continents.length === CONTINENTS.length) return WORLD_CENTER;
  // The narrowest arc holding every continent starts at one of their west ends.
  let best = { width: Infinity, center: WORLD_CENTER };
  for (const start of continents) {
    const west = BOUNDS[start][0];
    const width = Math.max(
      ...continents.map((c) => ((BOUNDS[c][0] - west + 360) % 360) + BOUNDS[c][2] - BOUNDS[c][0]),
    );
    if (width < best.width) best = { width, center: west + width / 2 };
  }
  if (best.width > 240) return WORLD_CENTER;
  const cut = (best.center + 180 + 360) % 360;
  const cutsRussia = continents.includes("Europe") && cut > RUSSIA[0] && cut < RUSSIA[1];
  return cutsRussia ? WORLD_CENTER : best.center;
}

export function createProjection(continents: readonly Continent[]): GeoProjection {
  return geoEqualEarth()
    .scale(EARTH_RADIUS)
    .translate([0, 0])
    .rotate([-centerLongitude(continents), 0])
    .precision(0.2);
}

/** The part of the map to show for these continents, in map units. */
export function frameOf(continents: readonly Continent[], projection: GeoProjection): Box {
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (lon: number, lat: number) => {
    const p = projection([lon, lat]);
    if (p) extend(box, p[0], p[1]);
  };
  if (continents.length === CONTINENTS.length) {
    for (let lat = WORLD_SOUTH; lat <= WORLD_NORTH; lat += 1) {
      add(WORLD_CENTER - 179.99, lat);
      add(WORLD_CENTER + 179.99, lat);
    }
    add(WORLD_CENTER, WORLD_NORTH);
    return box;
  }
  for (const c of continents) {
    const [w, s, e, n] = BOUNDS[c];
    for (let i = 0; i <= 20; i++) {
      const lon = w + ((e - w) * i) / 20;
      const lat = s + ((n - s) * i) / 20;
      add(lon, s);
      add(lon, n);
      add(w, lat);
      add(e, lat);
    }
  }
  return box;
}

export function extend(box: Box, x: number, y: number): void {
  box.x0 = Math.min(box.x0, x);
  box.y0 = Math.min(box.y0, y);
  box.x1 = Math.max(box.x1, x);
  box.y1 = Math.max(box.y1, y);
}

export function grow(box: Box, part: number): Box {
  const d = Math.max(box.x1 - box.x0, box.y1 - box.y0) * part;
  return { x0: box.x0 - d, y0: box.y0 - d, x1: box.x1 + d, y1: box.y1 + d };
}

export function centerOn(x: number, y: number, k: number, size: Size): View {
  return { k, x: size.width / 2 - x * k, y: size.height / 2 - y * k };
}

/** The view that shows the whole box, centered. */
export function fitBox(box: Box, size: Size, padding = 10): View {
  const k = Math.min(
    Math.max(size.width - 2 * padding, 1) / (box.x1 - box.x0),
    Math.max(size.height - 2 * padding, 1) / (box.y1 - box.y0),
  );
  return centerOn((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, k, size);
}

/**
 * The view for one country: it fills at most 45% of the screen, and at least `context`
 * map units around its center are visible. Never further out than the full frame.
 */
export function focusView(body: Box, context: number, frame: Box, size: Size): View {
  // Of a country reaching far outside the frame (Russia in a Europe game), show the part inside.
  const box = {
    x0: Math.max(body.x0, frame.x0),
    y0: Math.max(body.y0, frame.y0),
    x1: Math.min(body.x1, frame.x1),
    y1: Math.min(body.y1, frame.y1),
  };
  const b = box.x1 > box.x0 && box.y1 > box.y0 ? box : body;
  const fill = 0.45 * Math.min(size.width / (b.x1 - b.x0), size.height / (b.y1 - b.y0));
  const around = Math.min(size.width, size.height) / (2 * context);
  const k = Math.min(MAX_SCALE, Math.max(fitBox(frame, size).k, Math.min(fill, around)));
  return centerOn((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, k, size);
}

/** Smooth zoom and pan between two views (van Wijk and Nuij): zooms out to travel far. */
export function interpolateView(from: View, to: View, size: Size): (t: number) => View {
  const middle = (v: View) => [(size.width / 2 - v.x) / v.k, (size.height / 2 - v.y) / v.k] as const;
  const [ax, ay] = middle(from);
  const [bx, by] = middle(to);
  const w0 = size.width / from.k;
  const w1 = size.width / to.k;
  const distance = Math.hypot(bx - ax, by - ay);
  if (distance < 1e-6 * w0)
    return (t) => (t >= 1 ? to : centerOn(ax, ay, from.k * Math.pow(to.k / from.k, t), size));
  const rho = 1.2;
  const r2 = rho * rho;
  const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * distance * distance) / (2 * w0 * r2 * distance);
  const b1 = (w1 * w1 - w0 * w0 - r2 * r2 * distance * distance) / (2 * w1 * r2 * distance);
  const r0 = -Math.asinh(b0);
  const r1 = -Math.asinh(b1);
  const length = (r1 - r0) / rho;
  return (t) => {
    if (t >= 1) return to;
    const s = t * length;
    const u = (w0 / (r2 * distance)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0));
    const w = (w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0);
    return centerOn(ax + u * (bx - ax), ay + u * (by - ay), size.width / w, size);
  };
}
