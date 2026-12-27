import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTINENTS, COUNTRIES, countriesIn, findCountryByName, normalizeName } from "./countries";
import {
  applyGuess, buildDeck, DEFAULT_SETTINGS, endTurn, leaders, newTurn, parseSettings, rankPlayers, type Settings,
} from "./rules";

const find: Settings = { mode: "find", continents: ["Europe"], rounds: 10 };
const name: Settings = { ...find, mode: "name" };

describe("country data", () => {
  it("has a shape, name, and continent for every country", () => {
    const world = JSON.parse(readFileSync("public/world.json", "utf8"));
    const shapes = new Set(world.objects.countries.geometries.map((g: { id: string }) => g.id));
    expect(COUNTRIES).toHaveLength(197);
    expect(new Set(COUNTRIES.map((c) => c.id)).size).toBe(197);
    for (const c of COUNTRIES) {
      expect(shapes.has(c.id), c.name).toBe(true);
      expect(CONTINENTS).toContain(c.continent);
    }
  });
  it("finds every country by its name and aliases, without clashes", () => {
    for (const c of COUNTRIES)
      for (const n of [c.name, ...c.aliases]) expect(findCountryByName(n), n).toBe(c.id);
  });
  it.each([
    ["usa", "USA"], ["  United STATES ", "USA"], ["cote d'ivoire", "CIV"], ["Turkey", "TUR"], ["uk", "GBR"],
    ["St. Lucia", "LCA"], ["the gambia", "GMB"], ["Sao Tome & Principe", "STP"], ["Guinea Bissau", "GNB"],
    ["Guinea", "GIN"], ["Niger", "NER"], ["Congo", "COG"], ["DR Congo", "COD"], ["Czech Republic", "CZE"],
    ["the netherlands", "NLD"], ["South Korea", "KOR"], ["North Korea", "PRK"], ["Republic of Congo", "COG"], ["Cote d Ivoire", "CIV"], ["Kosovo", "XKX"],
  ])("accepts %s", (text, id) => expect(findCountryByName(text)).toBe(id));
  it("rejects text that is not a country", () => {
    for (const t of ["", "Atlantis", "Korea", "the", "Island"]) expect(findCountryByName(t), t).toBeUndefined();
    expect(normalizeName("Türkiye")).toBe("turkiye");
  });
});

describe("rules", () => {
  it("builds a deck without repeats from the chosen continents", () => {
    const deck = buildDeck({ ...find, continents: ["Europe", "Oceania"], rounds: 25 });
    expect(new Set(deck).size).toBe(25);
    const allowed = countriesIn(["Europe", "Oceania"]).map((c) => c.id);
    for (const id of deck) expect(allowed).toContain(id);
    expect(buildDeck({ ...find, continents: ["South America"], rounds: 25 })).toHaveLength(12);
    expect(buildDeck({ ...DEFAULT_SETTINGS, rounds: "all" })).toHaveLength(197);
  });
  it("gives 3, 2, 1, then 0 points", () => {
    let turn = newTurn();
    for (const [i, wrong] of ["DEU", "ITA", "ESP"].entries()) {
      expect(applyGuess(turn, "FRA", "FRA", find).turn.points).toBe(3 - i);
      turn = applyGuess(turn, "FRA", wrong, find).turn;
    }
    expect(turn).toMatchObject({ done: true, correct: false, points: 0 });
    expect(applyGuess(turn, "FRA", "FRA", find).result).toBe("ignored");
  });
  it("does not charge a try for repeats or unknown guesses", () => {
    const { turn } = applyGuess(newTurn(), "FRA", "DEU", find);
    expect(applyGuess(turn, "FRA", "DEU", find)).toEqual({ turn, result: "repeat" });
    expect(applyGuess(turn, "FRA", "BRA", find)).toEqual({ turn, result: "unknown" });
    expect(applyGuess(turn, "FRA", "Frnace", name)).toEqual({ turn, result: "unknown" });
    expect(applyGuess(turn, "FRA", "france", name).turn.points).toBe(2);
  });
  it("ends a skipped turn with no points", () => {
    expect(endTurn(newTurn())).toMatchObject({ done: true, correct: false, points: 0 });
  });
  it("finds ties and ranks players", () => {
    expect(leaders({ a: 5, b: 7, c: 7 })).toEqual(["b", "c"]);
    expect(rankPlayers([{ score: 1 }, { score: 7 }, { score: 7 }]).map((p) => p.rank)).toEqual([1, 1, 3]);
  });
  it("validates settings", () => {
    expect(parseSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    for (const bad of [null, {}, { ...find, continents: [] }, { ...find, rounds: 5 }, { ...find, mode: "x" }])
      expect(parseSettings(bad)).toBeNull();
  });
});
