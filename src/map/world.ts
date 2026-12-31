import type { Feature, MultiPolygon, Polygon } from "geojson";
import { feature, neighbors } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { getCountry } from "../shared/countries";
import { colorCountries } from "./color";

export interface Shape {
  id: string;
  feature: Feature<Polygon | MultiPolygon>;
  /** 0 to 5, or undefined for a territory, which is always gray. */
  color?: number;
}

type WorldTopology = Topology<{ countries: GeometryCollection }>;

export function readWorld(topology: WorldTopology): Shape[] {
  const { geometries } = topology.objects.countries;
  const ids = geometries.map((g) => String(g.id));
  const colors = colorCountries(ids, neighbors(geometries), (id) => getCountry(id) !== undefined);
  const { features } = feature(topology, topology.objects.countries);
  return features.map((f, i) => ({
    id: ids[i]!,
    feature: f as Feature<Polygon | MultiPolygon>,
    color: colors.get(ids[i]!),
  }));
}

let cached: Promise<Shape[]> | undefined;

/** Loads the shapes once. A failed load is forgotten, so calling again retries. */
export function loadWorld(): Promise<Shape[]> {
  cached ??= fetch("/world.json")
    .then((response) => {
      if (!response.ok) throw new Error(`world.json: ${response.status}`);
      return response.json() as Promise<WorldTopology>;
    })
    .then(readWorld)
    .catch((error: unknown) => {
      cached = undefined;
      throw error;
    });
  return cached;
}

/** Loads the shapes before a game needs them, so that its first round starts without a wait. */
export function preloadWorld(): void {
  loadWorld().catch(() => {
    // The map tries again and shows the error.
  });
}
