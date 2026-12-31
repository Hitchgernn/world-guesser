import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTINENTS, COUNTRIES, countriesIn, findCountryByName, normalizeName } from "./countries";
import {
  applyGuess, buildDeck, countriesWith, questionsFor, roundMs, withMode, DEFAULT_SETTINGS, endTurn, leaders, newTurn, parseSettings, rankPlayers, type Settings,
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

describe("letters mode", () => {
  const list: Settings = { mode: "letters", continents: ["Asia"], rounds: 5 };
  const guess = (turn: ReturnType<typeof newTurn>, text: string, letter = "T") => applyGuess(turn, letter, text, list);

  it("gives a point per country and ends when all are found", () => {
    const names = ["Turkmenistan", "tajikistan", "Thailand", "Taiwan", "East Timor", "Turkey"];
    expect(countriesWith("T", ["Asia"])).toHaveLength(names.length);
    let turn = newTurn();
    names.forEach((name, i) => {
      expect(turn.done).toBe(false);
      const out = guess(turn, name);
      expect(out.result, name).toBe("correct");
      expect(out.turn.points).toBe(i + 1);
      turn = out.turn;
    });
    expect(turn).toMatchObject({ done: true, correct: true, points: 6 });
  });
  it("does not count repeats, other letters, other continents, or typos", () => {
    const { turn } = guess(newTurn(), "Thailand");
    for (const [text, result] of [
      ["thailand", "repeat"], ["Japan", "other-letter"], ["Tunisia", "other-continent"], ["Tailand", "unknown"], ["", "unknown"],
    ] as const) expect(guess(turn, text), text).toEqual({ turn, result });
  });
  it("accepts both Congos and Ivory Coast under C, but not official names under R", () => {
    const africa: Settings = { ...list, continents: ["Africa"] };
    for (const text of ["Congo", "DR Congo", "Ivory Coast", "Cote d'Ivoire"])
      expect(applyGuess(newTurn(), "C", text, africa).result, text).toBe("correct");
    expect(applyGuess(newTurn(), "R", "Republic of Kenya", africa).result).toBe("other-letter");
  });
  it("asks each letter once, always with a country, for any single continent", () => {
    for (const c of CONTINENTS) {
      const deck = buildDeck({ mode: "letters", continents: [c], rounds: "all" });
      expect(deck.length, c).toBeGreaterThanOrEqual(3);
      expect(new Set(deck).size).toBe(deck.length);
      for (const letter of deck) expect(countriesWith(letter, [c]).length, c + letter).toBeGreaterThanOrEqual(2);
    }
    expect(questionsFor({ mode: "letters", continents: [...CONTINENTS] })).not.toContain("X");
  });
  it("only allows its own times, and keeps them when the new mode has them too", () => {
    expect(parseSettings({ ...list, seconds: 90 })).toEqual({ ...list, seconds: 90 });
    for (const seconds of [10, 45, 0, null, "60"]) expect(parseSettings({ ...list, seconds })).toBeNull();
    expect(withMode({ ...find, seconds: 60 }, "letters").seconds).toBe(60);
    expect(withMode({ ...find, seconds: 10 }, "letters")).not.toHaveProperty("seconds");
    expect(roundMs(find)).toBe(30_000);
    expect(roundMs({ ...find, seconds: 10 }, true)).toBe(10_000);
    expect(roundMs(list)).toBe(60_000);
  });
  it("only allows its own numbers of rounds", () => {
    expect(parseSettings(list)).toEqual(list);
    expect(parseSettings({ ...list, rounds: 25 })).toBeNull();
    expect(withMode({ ...find, rounds: 25 }, "letters").rounds).toBe(5);
    expect(withMode({ ...list, rounds: 3 }, "find").rounds).toBe(10);
    expect(withMode({ ...find, rounds: "all" }, "letters").rounds).toBe("all");
  });
});
