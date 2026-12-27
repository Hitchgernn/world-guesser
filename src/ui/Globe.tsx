import { geoGraticule10, geoOrthographic, geoPath } from "d3-geo";
import { memo, useEffect, useState } from "react";
import { feature, neighbors } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";

type World = Topology<{ countries: GeometryCollection }>;
interface Shape {
  d: string;
  color: number;
}

const SIZE = 600;
const path = geoPath(geoOrthographic().translate([SIZE / 2, SIZE / 2]).scale(SIZE / 2 - 8).rotate([-18, -18, 8]));
const grid = path(geoGraticule10()) ?? "";

function draw(world: World): Shape[] {
  const { countries } = world.objects;
  const near = neighbors(countries.geometries);
  const colors: number[] = [];
  return feature(world, countries).features.map((country, i) => {
    const used = near[i]!.map((n) => colors[n]);
    const free = [1, 2, 3, 4, 5, 6].map((_, k) => ((i + k) % 6) + 1);
    colors[i] = free.find((c) => !used.includes(c)) ?? 1;
    return { d: path(country) ?? "", color: colors[i] };
  });
}

/** Decoration for the menu pages. Stays a plain ocean globe if the shapes cannot be loaded. */
export const Globe = memo(function Globe() {
  const [shapes, setShapes] = useState<Shape[]>([]);
  useEffect(() => {
    let active = true;
    fetch("/world.json")
      .then((response) => response.json())
      .then((world: World) => active && setShapes(draw(world)))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return (
    <svg className="globe" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
      <circle cx={SIZE / 2} cy={SIZE / 2} r={SIZE / 2 - 8} className="globe-sea" />
      <path d={grid} className="globe-grid" />
      {shapes.map(({ d, color }, i) => d && <path key={i} d={d} fill={`var(--land-${color})`} className="globe-land" />)}
      <circle cx={SIZE / 2} cy={SIZE / 2} r={SIZE / 2 - 8} className="globe-rim" />
    </svg>
  );
});
