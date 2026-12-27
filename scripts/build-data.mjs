// Generates src/shared/countries.json (names, aliases, continents) and
// public/world.json (map shapes). Run with: node scripts/build-data.mjs
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { mergeArcs, feature } from "topojson-client";

const require = createRequire(import.meta.url);
const source = require("world-countries");
const world = structuredClone(require("world-atlas/countries-50m.json"));
const detailed = require("world-atlas/countries-10m.json");

// UN members, plus the two UN observers, Taiwan, and Kosovo.
const EXTRA = new Set(["VAT", "PSE", "TWN", "UNK"]);
// Regions drawn separately in the source data, joined to follow UN borders.
const MERGE_INTO = { Somaliland: "SOM", "N. Cyprus": "CYP" };
// The 50m map has no shape for these, so take it from the 10m map.
const FROM_DETAILED = ["TUV"];

const ALIASES = {
  USA: ["US", "USA", "America", "United States of America"],
  GBR: ["UK", "Great Britain", "Britain"],
  ARE: ["UAE", "Emirates"],
  COD: ["DRC", "Democratic Republic of the Congo", "Congo Kinshasa", "Congo DR"],
  COG: ["Congo", "Congo Brazzaville", "Congo Republic", "Republic of Congo"],
  CIV: ["Cote d'Ivoire", "Cote d Ivoire"], CPV: ["Cabo Verde"], CZE: ["Czech Republic"],
  MMR: ["Burma"], SWZ: ["Swaziland"], TLS: ["East Timor"], TUR: ["Turkey", "Turkiye"],
  MKD: ["Macedonia", "Republic of Macedonia"], NLD: ["Holland", "The Netherlands"], VAT: ["Vatican", "Holy See"],
  BIH: ["Bosnia", "Bosnia Herzegovina"], PRK: ["DPRK", "Korea North"], KOR: ["Korea South"],
  CAF: ["CAR"], PNG: ["PNG"], STP: ["Sao Tome"], ATG: ["Antigua"], TTO: ["Trinidad"],
  KNA: ["St Kitts", "Saint Kitts", "St Kitts and Nevis", "Kitts and Nevis"], LCA: ["St Lucia"],
  VCT: ["St Vincent", "Saint Vincent", "St Vincent and the Grenadines"],
  FSM: ["Federated States of Micronesia"], GMB: ["The Gambia"], BHS: ["The Bahamas"],
  BFA: ["Burkina"], LUX: ["Luxemburg"], PSE: ["State of Palestine"], TWN: ["Republic of China", "Chinese Taipei"],
};

// Listed as other names in the source, but nobody means the country by them.
const NOT_NAMES = new Set(["island", "timor"]);

const normalize = (s) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/['’`.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const idOf = (c) => (c.cca3 === "UNK" ? "XKX" : c.cca3);
const continentOf = (c) =>
  c.region !== "Americas" ? c.region : c.subregion === "South America" ? "South America" : "North America";

const playable = source.filter((c) => c.unMember || EXTRA.has(c.cca3));
const primary = new Map(playable.map((c) => [normalize(c.name.common), idOf(c)]));
const candidates = playable.map((c) => {
  const manual = ALIASES[c.cca3] ?? [];
  const listed = [c.name.official, ...c.altSpellings].filter((a) => normalize(a).length > 3 && !NOT_NAMES.has(normalize(a)));
  return { c, manual: new Set(manual.map(normalize)), listed: new Set(listed.map(normalize)) };
});
const uses = new Map();
for (const { manual, listed } of candidates)
  for (const a of new Set([...manual, ...listed])) uses.set(a, (uses.get(a) ?? 0) + 1);

const countries = candidates.map(({ c, manual, listed }) => {
  const own = normalize(c.name.common);
  const aliases = [...new Set([...manual, ...listed])].filter(
    (a) => a !== own && !primary.has(a) && (manual.has(a) || uses.get(a) === 1),
  );
  return { id: idOf(c), name: c.name.common, continent: continentOf(c), aliases };
}).sort((a, b) => a.name.localeCompare(b.name, "en"));

// Map shapes, keyed by the same three-letter ids.
const byNumber = new Map(source.map((c) => [c.ccn3, idOf(c)]));
const geoms = world.objects.countries.geometries;
const keyed = new Map();
const rest = [];
for (const g of geoms) {
  const name = g.properties.name;
  const id = MERGE_INTO[name] ?? (name === "Kosovo" ? "XKX" : byNumber.get(g.id));
  if (!id) rest.push(g);
  else keyed.set(id, [...(keyed.get(id) ?? []), g]);
}
const out = [];
for (const [id, group] of keyed) {
  const g = group.length > 1 ? mergeArcs(world, group) : group[0];
  out.push({ type: g.type, arcs: g.arcs, id });
}
rest.forEach((g, i) => out.push({ type: g.type, arcs: g.arcs, id: `_${i}` }));

const { scale, translate } = world.transform;
for (const id of FROM_DETAILED) {
  const number = source.find((c) => c.cca3 === id).ccn3;
  const g = detailed.objects.countries.geometries.find((x) => x.id === number);
  const { geometry } = feature(detailed, g);
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const arcs = polygons.map((rings) => rings.map((ring) => {
    let px = 0, py = 0;
    const arc = ring.map(([x, y]) => {
      const qx = Math.round((x - translate[0]) / scale[0]);
      const qy = Math.round((y - translate[1]) / scale[1]);
      const d = [qx - px, qy - py];
      px = qx; py = qy;
      return d;
    });
    world.arcs.push(arc);
    return [world.arcs.length - 1];
  }));
  out.push({ type: "MultiPolygon", arcs, id });
}
world.objects = { countries: { type: "GeometryCollection", geometries: out } };

const shapes = new Set(out.map((g) => g.id));
const missing = countries.filter((c) => !shapes.has(c.id));
if (missing.length) throw new Error(`No shape for: ${missing.map((c) => c.name).join(", ")}`);

writeFileSync("src/shared/countries.json", `[\n${countries.map((c) => "  " + JSON.stringify(c)).join(",\n")}\n]\n`);
writeFileSync("public/world.json", JSON.stringify(world));
console.log(`${countries.length} countries, ${out.length} shapes`);
