import type { Continent } from "./countries";

/** How a country is painted on top of its normal color. */
export type MapMark = "highlight" | "wrong" | "correct" | "missed";

/** Props of WorldMap, the default export of src/map/WorldMap.tsx. */
export interface WorldMapProps {
  /** Continents in play. The map frames these; every other country is gray and not clickable. */
  continents: readonly Continent[];
  /** Country id to mark. "highlight" is the country to name in name mode. */
  marks?: Readonly<Record<string, MapMark>>;
  /**
   * CSS colors for marked countries that belong to a player. When set, even if empty, all other
   * countries turn pale so that these stand out.
   */
  owners?: Readonly<Record<string, string>>;
  /** Called with a country id. Leave out to make the map view-only (zoom and pan still work). */
  onPick?: (countryId: string) => void;
  /** Move the view so this country is clearly visible. Return to the full frame when unset. */
  focusId?: string;
  /** Show country names on hover. Only used when the answer is no longer secret. */
  showNames?: boolean;
  /** Called once the map is on the screen. */
  onReady?: () => void;
}
