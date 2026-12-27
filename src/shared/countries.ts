import data from "./countries.json";

export const CONTINENTS = ["Africa", "Asia", "Europe", "North America", "South America", "Oceania"] as const;
export type Continent = (typeof CONTINENTS)[number];

export interface Country {
  /** Three-letter id, also the id of the shape in /world.json. */
  id: string;
  name: string;
  continent: Continent;
  /** Other accepted names, already normalized. */
  aliases: string[];
}

export const COUNTRIES = data as Country[];

const byId = new Map(COUNTRIES.map((c) => [c.id, c]));
export const getCountry = (id: string): Country | undefined => byId.get(id);
export const countryName = (id: string): string => byId.get(id)?.name ?? id;

export function countriesIn(continents: readonly Continent[]): Country[] {
  return COUNTRIES.filter((c) => continents.includes(c.continent));
}

/** Countries people also look for under another letter than the one of their name here. */
const LETTERS: Record<string, string[]> = { CIV: ["C", "I"], COD: ["C", "D"], COG: ["C"] };

/** The capital letters this country counts for in the letters mode. */
export const lettersOf = (country: Country): string[] =>
  LETTERS[country.id] ?? [normalizeName(country.name).charAt(0).toUpperCase()];

/** Lowercase, without accents or punctuation, so "Côte d'Ivoire" equals "cote divoire". */
export function normalizeName(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const byName = new Map<string, string>();
for (const c of COUNTRIES) for (const a of c.aliases) byName.set(a, c.id);
for (const c of COUNTRIES) byName.set(normalizeName(c.name), c.id);

/** The id of the country with this name or alias, or undefined if there is none. */
export function findCountryByName(text: string): string | undefined {
  const key = normalizeName(text);
  return byName.get(key) ?? byName.get(key.replace(/^the /, "")) ?? byName.get(key.replace(/^st /, "saint "));
}
