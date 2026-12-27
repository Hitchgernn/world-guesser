import { useId } from "react";
import { CONTINENTS, countriesIn, type Continent } from "../shared/countries";
import type { GameMode, RoundCount, Settings } from "../shared/rules";
import { KeyboardIcon, PinIcon } from "./icons";

export const MODE_LABEL: Record<GameMode, string> = { find: "Find it", name: "Name it" };
const MODES: { mode: GameMode; text: string; icon: typeof PinIcon }[] = [
  { mode: "find", text: "Read a country's name, then click it on the map.", icon: PinIcon },
  { mode: "name", text: "See a country light up, then type its name.", icon: KeyboardIcon },
];
const ROUNDS: RoundCount[] = [10, 25, "all"];

export function roundsPlayed(settings: Settings): number {
  const available = countriesIn(settings.continents).length;
  return settings.rounds === "all" ? available : Math.min(settings.rounds, available);
}

export function continentsLabel(continents: readonly Continent[]): string {
  return continents.length === CONTINENTS.length ? "All continents" : continents.join(", ");
}

export const settingsLabel = (s: Settings): string =>
  `${MODE_LABEL[s.mode]}, ${continentsLabel(s.continents)}, ${roundsPlayed(s)} rounds`;

interface Props {
  settings: Settings;
  /** Leave out to show the settings read-only. The continents may be empty while editing. */
  onChange?: (settings: Settings) => void;
  disabled?: boolean;
}

export function SettingsForm({ settings, onChange, disabled }: Props) {
  const id = useId();
  const { mode, continents, rounds } = settings;
  const available = countriesIn(continents).length;
  const all = continents.length === CONTINENTS.length;

  if (!onChange) {
    return (
      <dl className="settings-view">
        <div><dt>Game</dt><dd>{MODE_LABEL[mode]}<small>{MODES.find((m) => m.mode === mode)!.text}</small></dd></div>
        <div><dt>Continents</dt><dd>{continentsLabel(continents)}</dd></div>
        <div><dt>Rounds</dt><dd>{roundsPlayed(settings)}</dd></div>
      </dl>
    );
  }

  const toggle = (continent: Continent) =>
    onChange({
      ...settings,
      continents: CONTINENTS.filter((c) => (c === continent ? !continents.includes(c) : continents.includes(c))),
    });

  return (
    <div className="settings">
      <fieldset disabled={disabled}>
        <legend>Game</legend>
        <div className="mode-options">
          {MODES.map(({ mode: value, text, icon: ModeIcon }) => (
            <label key={value} className="mode-option">
              <input type="radio" name={`${id}-mode`} checked={mode === value} onChange={() => onChange({ ...settings, mode: value })} />
              <span className="mode-icon"><ModeIcon size={28} /></span>
              <span><strong>{MODE_LABEL[value]}</strong><small>{text}</small></span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset disabled={disabled} aria-describedby={`${id}-continents`}>
        <legend>Continents</legend>
        <div className="continent-options">
          <label className="pick pick-all">
            <input type="checkbox" checked={all} onChange={() => onChange({ ...settings, continents: all ? [] : [...CONTINENTS] })} />
            <span>All</span>
          </label>
          {CONTINENTS.map((c) => (
            <label key={c} className="pick">
              <input type="checkbox" checked={continents.includes(c)} onChange={() => toggle(c)} />
              <span>{c}</span>
            </label>
          ))}
        </div>
        <p id={`${id}-continents`} className={available ? "hint" : "field-error"} aria-live="polite">
          {available ? `${available} countries to choose from.` : "Choose at least one continent."}
        </p>
      </fieldset>

      <fieldset disabled={disabled}>
        <legend>Rounds</legend>
        <div className="round-options">
          {ROUNDS.map((value) => (
            <label key={value} className="pick">
              <input type="radio" name={`${id}-rounds`} checked={rounds === value} onChange={() => onChange({ ...settings, rounds: value })} />
              <span>{value === "all" ? (available ? `All ${available}` : "All") : value}</span>
            </label>
          ))}
        </div>
        <p className="hint" aria-live="polite">
          {available > 0 && rounds !== "all" && available < rounds
            ? `Only ${available} countries here, so you will play ${available} rounds.`
            : "Each country comes up once."}
        </p>
      </fieldset>
    </div>
  );
}
