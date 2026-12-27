import { geoPath, type GeoProjection } from "d3-geo";
import type { Position } from "geojson";
import { getCountry, type Continent } from "../shared/countries";
import { createProjection, extend, frameOf, type Box } from "./frame";
import type { Shape } from "./world";

export interface MapShape {
  id: string;
  d: string;
  color?: number;
  playable: boolean;
}

/** Where a playable country is on the map, in map units (10 km). */
export interface Place {
  id: string;
  /** A point on the main landmass, for circles, icons, and labels. */
  x: number;
  y: number;
  /** Square root of the area of the main landmass. */
  size: number;
  /** Main landmass plus large parts close to it. */
  body: Box;
  /** How much to show around the country so that players recognise the region. */
  context: number;
}

export interface MapGeometry {
  shapes: MapShape[];
  places: Map<string, Place>;
  frame: Box;
}

/** Kiribati's largest island is far from its capital and from its neighbours, so use Tarawa. */
const MAIN_POINT: Record<string, readonly [number, number]> = { KIR: [173, 1.4] };

const MIN_CONTEXT = 70;
const MAX_CONTEXT = 300;
/** Countries at least this large help players see where they are. */
const LANDMARK_SIZE = 10;

export function buildGeometry(world: readonly Shape[], continents: readonly Continent[]): MapGeometry {
  const projection = createProjection(continents);
  const path = geoPath(projection).digits(2);
  const shapes: MapShape[] = [];
  const places = new Map<string, Place>();
  const landmarks: { id: string; x: number; y: number }[] = [];

  for (const { id, feature, color } of world) {
    const country = getCountry(id);
    const playable = country !== undefined && continents.includes(country.continent);
    shapes.push({ id, d: path(feature) ?? "", color, playable });

    const main = mainLand(id, feature.geometry, projection);
    if (main.size >= LANDMARK_SIZE) landmarks.push({ id, x: main.x, y: main.y });
    if (playable) places.set(id, { id, ...main, context: MIN_CONTEXT });
  }
  for (const place of places.values()) {
    const distances = landmarks
      .filter((l) => l.id !== place.id)
      .map((l) => Math.hypot(l.x - place.x, l.y - place.y))
      .sort((a, b) => a - b);
    place.context = Math.min(MAX_CONTEXT, Math.max(MIN_CONTEXT, (distances[2] ?? 0) * 1.15));
  }
  return { shapes, places, frame: frameOf(continents, projection) };
}

function mainLand(id: string, geometry: Shape["feature"]["geometry"], projection: GeoProjection) {
  const path = geoPath(projection);
  const parts = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates)
    .map((coordinates) => {
      const polygon = { type: "Polygon" as const, coordinates };
      const [[x0, y0], [x1, y1]] = path.bounds(polygon);
      return { polygon, area: path.area(polygon), box: { x0, y0, x1, y1 } };
    })
    .sort((a, b) => b.area - a.area);

  const point = MAIN_POINT[id];
  let main = parts[0]!;
  if (point) {
    const [px, py] = projection([...point])!;
    const distance = ({ box }: typeof main) => Math.hypot((box.x0 + box.x1) / 2 - px, (box.y0 + box.y1) / 2 - py);
    main = parts.reduce((a, b) => (distance(b) < distance(a) ? b : a));
  }

  const body = { ...main.box };
  const reach = 0.25 * Math.max(body.x1 - body.x0, body.y1 - body.y0);
  for (const { area, box } of parts) {
    const gap = Math.max(main.box.x0 - box.x1, box.x0 - main.box.x1, main.box.y0 - box.y1, box.y0 - main.box.y1);
    if (area < 0.08 * main.area || gap > reach) continue;
    extend(body, box.x0, box.y0);
    extend(body, box.x1, box.y1);
  }
  const ring = main.polygon.coordinates[0]!.map((p) => projection([p[0]!, p[1]!])!);
  const [x, y] = innerPoint(ring, path.centroid(main.polygon));
  return { x, y, size: Math.sqrt(main.area), body };
}

/** The centroid if it is on land, otherwise the grid point furthest from the coast. */
export function innerPoint(ring: readonly Position[], centroid: [number, number]): [number, number] {
  if (isInside(ring, centroid[0], centroid[1])) return centroid;
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of ring) extend(box, x!, y!);
  let best = centroid;
  let bestDistance = 0;
  const steps = 16;
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < steps; j++) {
      const x = box.x0 + ((i + 0.5) / steps) * (box.x1 - box.x0);
      const y = box.y0 + ((j + 0.5) / steps) * (box.y1 - box.y0);
      if (!isInside(ring, x, y)) continue;
      let distance = Infinity;
      for (const [px, py] of ring) distance = Math.min(distance, Math.hypot(px! - x, py! - y));
      if (distance > bestDistance) {
        bestDistance = distance;
        best = [x, y];
      }
    }
  return best;
}

function isInside(ring: readonly Position[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i] as [number, number];
    const [bx, by] = ring[j] as [number, number];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
