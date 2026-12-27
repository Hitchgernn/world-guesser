import { useEffect, useState } from "react";
import { CONTINENTS } from "../shared/countries";
import type { WorldMapProps } from "../shared/map";
import { MapView } from "./MapView";
import { loadWorld, type Shape } from "./world";
import "./WorldMap.css";

export default function WorldMap(props: WorldMapProps) {
  const [world, setWorld] = useState<Shape[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    loadWorld().then(
      (shapes) => current && setWorld(shapes),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  if (world) {
    // A new array with the same continents must not reset the map.
    const chosen = CONTINENTS.filter((c) => props.continents.includes(c));
    return <MapView {...props} world={world} continentKey={(chosen.length ? chosen : CONTINENTS).join()} />;
  }
  return (
    <div className="wm wm-message" data-testid="map">
      {failed ? (
        <div role="alert">
          <p>The map could not be loaded.</p>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : (
        <p role="status">Loading map…</p>
      )}
    </div>
  );
}
