import { useEffect } from "react";
import { countryName } from "../../shared/countries";
import type { Settings } from "../../shared/rules";
import { Page } from "../Page";
import { navigate } from "../router";
import { settingsLabel } from "../SettingsForm";
import { saveBest } from "../storage";
import type { SoloSummary } from "./solo";

function headline(share: number): string {
  if (share === 1) return "Perfect game!";
  if (share >= 0.8) return "You know your world!";
  if (share >= 0.5) return "Nice round!";
  return "Good practice!";
}

interface Props {
  settings: Settings;
  summary: SoloSummary;
  /** The best score before this game. */
  bestBefore: number | null;
  onPlayAgain: () => void;
  onSettings: () => void;
}

export function SoloResult({ settings, summary, bestBefore, onPlayAgain, onSettings }: Props) {
  const { score, max, firstTry, missed } = summary;
  useEffect(() => saveBest(settings, score), [settings, score]);
  const isBest = score > (bestBefore ?? 0);

  return (
    <Page title={headline(score / max)} onBack={() => navigate("/")} backLabel="Back to start">
      <section className="card result">
        <div className="result-score">
          <p className="big-score"><strong>{score}</strong> <span>out of {max} points</span></p>
          {isBest && <p className="best is-new">New best score!</p>}
          {!isBest && !!bestBefore && <p className="best">Your best: {bestBefore}</p>}
        </div>
        <p>
          <strong>{firstTry} of {max / 3}</strong> found on the first try.
          <br /><span className="soft">{settingsLabel(settings)}</span>
        </p>
        {missed.length > 0 ? (
          <div>
            <h2>Missed countries ({missed.length})</h2>
            <ul className="missed">{missed.map((id) => <li key={id}>{countryName(id)}</li>)}</ul>
          </div>
        ) : (
          <p>You did not miss a single country.</p>
        )}
        <div className="actions">
          <button type="button" className="btn btn-primary btn-big" onClick={onPlayAgain}>Play again</button>
          <button type="button" className="btn btn-big" onClick={onSettings}>Change settings</button>
        </div>
      </section>
    </Page>
  );
}
