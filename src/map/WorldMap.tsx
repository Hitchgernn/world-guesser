import { countriesIn } from "../shared/countries";
import type { WorldMapProps } from "../shared/map";

/** Placeholder: a list of buttons. The real map replaces this file. */
export default function WorldMap({ continents, marks = {}, onPick }: WorldMapProps) {
  return (
    <div data-testid="map" style={{ overflow: "auto", height: "100%" }}>
      {countriesIn(continents).map((c) => (
        <button key={c.id} data-country={c.id} data-mark={marks[c.id]} disabled={!onPick} onClick={() => onPick?.(c.id)}>
          {c.id}
        </button>
      ))}
    </div>
  );
}
