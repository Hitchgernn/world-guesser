import { readFileSync } from "node:fs";
import { neighbors } from "topojson-client";
import { describe, expect, it } from "vitest";
import { CONTINENTS, countriesIn, type Continent } from "../shared/countries";
import { centerLongitude, fitBox, focusView, interpolateView, MAX_SCALE } from "./frame";
import { buildGeometry, innerPoint } from "./geometry";
import { AMBIGUOUS, circlesAt, needsCircle, pickAt, placeLabels } from "./tiny";
import { readWorld } from "./world";

const topology = JSON.parse(readFileSync("public/world.json", "utf8"));
const world = readWorld(topology);
const whole = buildGeometry(world, CONTINENTS);
const desktop = { width: 1440, height: 810 };

describe("coloring", () => {
  it("gives neighbours different colors and territories none", () => {
    const next = neighbors(topology.objects.countries.geometries);
    world.forEach((shape, i) => {
      if (shape.color === undefined) return;
      for (const n of next[i]!) expect(world[n]!.color, `${shape.id}-${world[n]!.id}`).not.toBe(shape.color);
    });
    expect(world.find((s) => s.id === "GRL")!.color).toBeUndefined();
    expect(readWorld(topology).map((s) => s.color)).toEqual(world.map((s) => s.color));
  });
});

describe("framing", () => {
  it.each(CONTINENTS.map((c) => [c]))("holds every country of %s", (continent: Continent) => {
    const { places, frame } = buildGeometry(world, [continent]);
    expect(places.size).toBe(countriesIn([continent]).length);
    for (const p of places.values()) {
      if (p.id === "RUS") continue; // its middle is in Siberia
      expect(p.x > frame.x0 && p.x < frame.x1 && p.y > frame.y0 && p.y < frame.y1, p.id).toBe(true);
    }
  });

  it("turns the globe for Oceania and never cuts Russia in a Europe game", () => {
    expect(centerLongitude(["Oceania"])).toBe(151);
    for (const other of CONTINENTS) {
      const cut = (centerLongitude(["Europe", other]) + 540) % 360;
      expect(cut > 27 && cut < 190.5, other).toBe(false);
    }
  });

  it("focuses on the main landmass with surroundings", () => {
    const home = fitBox(whole.frame, desktop).k;
    const france = whole.places.get("FRA")!;
    expect((france.body.x1 - france.body.x0) * 10).toBeLessThan(1500);
    const scale = (id: string) => {
      const p = whole.places.get(id)!;
      return focusView(p.body, p.context, whole.frame, desktop).k;
    };
    expect(scale("VAT")).toBeGreaterThan(scale("FRA"));
    expect(scale("FRA")).toBeGreaterThan(2 * home);
    expect(scale("RUS")).toBeGreaterThanOrEqual(home);
    expect(scale("VAT")).toBeLessThanOrEqual(MAX_SCALE);
  });

  it("interpolates from one view to the other", () => {
    const from = { k: 1, x: 0, y: 0 };
    const to = { k: 4, x: -900, y: -200 };
    const at = interpolateView(from, to, desktop);
    expect(at(0).k).toBeCloseTo(1);
    expect(at(0).x).toBeCloseTo(0);
    expect(at(0.9999).k).toBeCloseTo(4, 1);
    expect(at(1)).toBe(to);
  });

  it("finds a point on land for curved countries", () => {
    const u = [[0, 0], [10, 0], [10, 10], [8, 10], [8, 2], [2, 2], [2, 10], [0, 10], [0, 0]];
    const [x, y] = innerPoint(u, [5, 5]);
    expect(x < 2 || x > 8 || y < 2).toBe(true);
  });
});

describe("tiny countries", () => {
  it("circles them until the shape is large enough", () => {
    const malta = whole.places.get("MLT")!;
    expect(needsCircle(malta, 0.4)).toBe(true);
    expect(needsCircle(malta, 10)).toBe(false);
    expect(needsCircle(whole.places.get("FRA")!, 0.1)).toBe(false);
    expect(needsCircle(whole.places.get("SVN")!, 0.1, "missed")).toBe(true);
  });

  const circles = [
    { id: "A", x: 100, y: 100, r: 11 },
    { id: "B", x: 110, y: 100, r: 11 },
  ];
  it("picks the nearest center, then the shape, then a circle near the finger", () => {
    const big = { id: "BIG", pixels: 200 };
    expect(pickAt({ x: 104, y: 100 }, circles, undefined, false, true)).toBe("A");
    expect(pickAt({ x: 106, y: 100 }, circles, undefined, false, true)).toBe("B");
    expect(pickAt({ x: 128, y: 100 }, circles, big, true, true)).toBe("BIG");
    expect(pickAt({ x: 128, y: 100 }, circles, undefined, true, true)).toBe("B");
    expect(pickAt({ x: 128, y: 100 }, circles, undefined, false, true)).toBeUndefined();
  });
  it("never takes a click on another country's land for the tiny one next to it", () => {
    const big = { id: "BIG", pixels: 200 };
    const small = { id: "SMALL", pixels: 12 };
    expect(pickAt({ x: 98, y: 100 }, circles, big, false, true)).toBe("A");
    expect(pickAt({ x: 92, y: 100 }, circles, big, false, true)).toBe("BIG");
    expect(pickAt({ x: 98, y: 100 }, circles, small, false, true)).toBe(AMBIGUOUS);
    expect(pickAt({ x: 92, y: 100 }, circles, { id: "BIG", pixels: 60 }, true, true)).toBe(AMBIGUOUS);
    expect(pickAt({ x: 92, y: 100 }, circles, big, true, true)).toBe("A");
    expect(pickAt({ x: 90, y: 100 }, circles, big, true, true)).toBe("BIG");
    expect(pickAt({ x: 90, y: 100 }, circles, small, true, false)).toBe("SMALL");
    expect(pickAt({ x: 98, y: 100 }, circles, { id: "A", pixels: 3 }, true, true)).toBe("A");
  });

  it("shrinks crowded circles on phones only, and never marked ones", () => {
    const view = { k: 1, x: 0, y: 0 };
    const radii = (width: number) => circlesAt(circles, view, { width, height: 844 }, { B: "missed" }).map((c) => c.r);
    expect(radii(390)).toEqual([5, 11]);
    expect(radii(1440)).toEqual([11, 11]);
  });

  it("keeps labels apart", () => {
    const label = { x: 0, y: 0, width: 50 };
    expect(placeLabels([label, label, { ...label, x: 200 }])).toEqual([26, -26, 26]);
  });
});
