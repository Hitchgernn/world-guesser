import { useEffect, useState } from "react";
import type { Settings } from "../../shared/rules";
import { preloadWorld } from "../../map/world";
import { Page } from "../Page";
import { navigate, up } from "../router";
import { SettingsForm } from "../SettingsForm";
import { loadSoloSettings, saveSoloSettings } from "../storage";
import { SoloGame } from "./SoloGame";

export default function SoloPage({ playing }: { playing: boolean }) {
  const [settings, setSettings] = useState(loadSoloSettings);
  const [game, setGame] = useState<{ id: number; settings: Settings } | null>(null);
  const newGame = (chosen: Settings) => setGame((last) => ({ id: (last?.id ?? 0) + 1, settings: chosen }));

  useEffect(preloadWorld, []);

  // A reload loses a running solo game: start again from the settings.
  const lost = playing && !game;
  useEffect(() => {
    if (lost) navigate("/solo", { replace: true });
  }, [lost]);

  if (playing && game) {
    return (
      <SoloGame
        key={game.id} settings={game.settings} onPlayAgain={() => newGame(game.settings)} onSettings={() => up("/solo")}
      />
    );
  }

  const ready = settings.continents.length > 0;
  return (
    <Page title="Play solo" onBack={() => up("/")} backLabel="Back to start">
      <form
        className="card form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          saveSoloSettings(settings);
          newGame(settings);
          navigate("/solo/play");
        }}
      >
        <SettingsForm settings={settings} onChange={setSettings} />
        <button type="submit" className="btn btn-primary btn-big" disabled={!ready}>Start game</button>
      </form>
    </Page>
  );
}
