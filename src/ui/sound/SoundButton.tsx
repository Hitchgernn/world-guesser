import { useSyncExternalStore } from "react";
import { MusicIcon, SoundIcon, SoundOffIcon } from "../icons";
import type { SoundLevel } from "../storage";
import { nextLevel, soundLevel, subscribe } from "./sound";

const TEXT: Record<SoundLevel, string> = { all: "Music and sounds on", effects: "Sounds on, music off", off: "Sound off" };

export function SoundButton() {
  const level = useSyncExternalStore(subscribe, soundLevel);
  const Icon = level === "all" ? MusicIcon : level === "effects" ? SoundIcon : SoundOffIcon;
  return (
    <button
      type="button" className="sound-button" aria-label={`${TEXT[level]}. Change`} title={TEXT[level]}
      // Keeps the keyboard open while typing names.
      onMouseDown={(e) => e.preventDefault()} onClick={nextLevel}
    >
      <Icon size={22} />
    </button>
  );
}
