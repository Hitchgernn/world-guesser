import { useId } from "react";
import { CONTINENTS, countriesIn, type Continent } from "../shared/countries";
import {
  DEFAULT_SECONDS, questionsFor, ROUND_CHOICES, TIME_CHOICES, withMode, type GameMode, type Seconds, type Settings,
} from "../shared/rules";
import { KeyboardIcon, LetterIcon, PinIcon } from "./icons";

export const MODE_LABEL: Record<GameMode, string> = { find: "Find it", name: "Name it", letters: "List it" };
const RACE_TEXT = "Get a letter and race to type its countries. The first to name one gets it.";
const MODES: { mode: GameMode; text: string; icon: typeof PinIcon }[] = [
  { mode: "find", text: "Read a country's name, then click it on the map.", icon: PinIcon },
  { mode: "name", text: "See a country light up, then type its name.", icon: KeyboardIcon },
  { mode: "letters", text: "Get a letter, then type every country that starts with it.", icon: LetterIcon },
];

export function roundsPlayed(settings: Settings): number {
  const available = questionsFor(settings).length;
  return settings.rounds === "all" ? available : Math.min(settings.rounds, available);
}

export function continentsLabel(continents: readonly Continent[]): string {
  return continents.length === CONTINENTS.length ? "All continents" : continents.join(", ");
}

/** Undefined means no time limit, which only exists when playing alone. */
const secondsOf = ({ mode, seconds }: Settings, online?: boolean): Seconds | undefined =>
  seconds ?? (online ? DEFAULT_SECONDS[mode] : undefined);

export function settingsLabel(s: Settings, online?: boolean): string {
  const seconds = secondsOf(s, online);
  return `${MODE_LABEL[s.mode]}, ${continentsLabel(s.continents)}, ${roundsPlayed(s)} rounds${seconds ? `, ${seconds} seconds each` : ""}`;
}

interface Props {
  settings: Settings;
  /** Leave out to show the settings read-only. The continents may be empty while editing. */
  onChange?: (settings: Settings) => void;
  disabled?: boolean;
  online?: boolean;
}

export function SettingsForm({ settings, onChange, disabled, online }: Props) {
  const describe = (m: GameMode) => (online && m === "letters" ? RACE_TEXT : MODES.find((x) => x.mode === m)!.text);
  const id = useId();
  const { mode, continents, rounds } = settings;
  const available = countriesIn(continents).length;
  const seconds = secondsOf(settings, online);
  const questions = questionsFor(settings).length;
  const all = continents.length === CONTINENTS.length;

  if (!onChange) {
    return (
      <dl className="settings-view">
        <div><dt>Game</dt><dd>{MODE_LABEL[mode]}<small>{describe(mode)}</small></dd></div>
        <div><dt>Continents</dt><dd>{continentsLabel(continents)}</dd></div>
        <div><dt>Rounds</dt><dd>{roundsPlayed(settings)}</dd></div>
        <div><dt>Time per round</dt><dd>{seconds ? `${seconds} seconds` : "No limit"}</dd></div>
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
          {MODES.map(({ mode: value, icon: ModeIcon }) => (
            <label key={value} className="mode-option">
              <input type="radio" name={`${id}-mode`} checked={mode === value} onChange={() => onChange(withMode(settings, value))} />
              <span className="mode-icon"><ModeIcon size={28} /></span>
              <span><strong>{MODE_LABEL[value]}</strong><small>{describe(value)}</small></span>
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
          {ROUND_CHOICES[mode].map((value) => (
            <label key={value} className="pick">
              <input type="radio" name={`${id}-rounds`} checked={rounds === value} onChange={() => onChange({ ...settings, rounds: value })} />
              <span>{value === "all" ? (questions ? `All ${questions}` : "All") : value}</span>
            </label>
          ))}
        </div>
        <p className="hint" aria-live="polite">
          {questions > 0 && rounds !== "all" && questions < rounds
            ? `Only ${questions} ${mode === "letters" ? "letters" : "countries"} here, so you will play ${questions} rounds.`
            : `Each ${mode === "letters" ? "letter" : "country"} comes up once.`}
        </p>
      </fieldset>

      <fieldset disabled={disabled}>
        <legend>Time per round</legend>
        <div className="round-options">
          {[...(online ? [] : [undefined]), ...TIME_CHOICES[mode]].map((value) => (
            <label key={value ?? "none"} className="pick">
              <input type="radio" name={`${id}-seconds`} checked={seconds === value} onChange={() => onChange({ ...settings, seconds: value })} />
              <span>{value ? <>{value} <abbr title="seconds">s</abbr></> : "No limit"}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
