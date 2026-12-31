import { loadSound, saveSound, SOUND_LEVELS, type SoundLevel } from "../storage";
import { playMusicStep, playSound, stepLength, type SoundName } from "./synth";

/*
 * Plays the sounds of the game. Browsers only allow sound after the player has touched the page,
 * so the audio starts with the first click or key. Without Web Audio everything here does nothing.
 */

const EFFECTS_VOLUME = 0.6;
const MUSIC_VOLUME = 0.16;
/** Sounds that could not start within this time are dropped, they would come at the wrong moment. */
const LATE_MS = 500;
const LOOK_AHEAD_S = 0.2;
const GESTURES = ["pointerdown", "pointerup", "keydown", "click"] as const;

interface Audio {
  ctx: AudioContext;
  effects: GainNode;
  music: GainNode;
}
let audio: Audio | null = null;
let level: SoundLevel = loadSound();
const listeners = new Set<() => void>();

let timer: ReturnType<typeof setInterval> | undefined;
let tense = false;
let step = 0;
let nextStepAt = 0;

function open(): Audio | null {
  if (audio || typeof AudioContext === "undefined") return audio;
  try {
    const ctx = new AudioContext();
    // Many sounds at once must not distort.
    const limiter = ctx.createDynamicsCompressor();
    limiter.connect(ctx.destination);
    const effects = ctx.createGain();
    effects.gain.value = EFFECTS_VOLUME;
    effects.connect(limiter);
    const music = ctx.createGain();
    music.gain.value = 0;
    music.connect(limiter);
    audio = { ctx, effects, music };
  } catch {
    // The game goes on without sound.
  }
  return audio;
}

const wake = () => {
  if (level === "off") return;
  const ctx = open()?.ctx;
  if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
};
const onVisibility = () => {
  if (!audio) return;
  if (document.visibilityState === "hidden") audio.ctx.suspend().catch(() => {});
  else wake();
};

/** Lets the first touch or key turn the audio on. Returns a function that undoes this. */
export function listenForGestures(): () => void {
  for (const type of GESTURES) window.addEventListener(type, wake, { capture: true, passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    for (const type of GESTURES) window.removeEventListener(type, wake, { capture: true });
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

/** `number` is the streak for "correct" and the seconds left for "tick". */
export function play(name: SoundName, number?: number, delay = 0): void {
  if (level === "off" || !audio || document.visibilityState === "hidden") return;
  const { ctx, effects } = audio;
  const start = () => playSound(ctx, effects, ctx.currentTime + 0.01 + delay, name, number);
  if (ctx.state === "running") return start();
  const asked = performance.now();
  ctx.resume().then(() => performance.now() - asked < LATE_MS && start(), () => {});
}

function scheduleMusic(): void {
  if (!audio || audio.ctx.state !== "running") return;
  const { ctx, music } = audio;
  const on = level === "all";
  music.gain.setTargetAtTime(on ? MUSIC_VOLUME : 0, ctx.currentTime, 0.1);
  if (!on) return;
  if (nextStepAt < ctx.currentTime) nextStepAt = ctx.currentTime + 0.05;
  while (nextStepAt < ctx.currentTime + LOOK_AHEAD_S) {
    playMusicStep(ctx, music, nextStepAt, step++, tense);
    nextStepAt += stepLength(tense);
  }
}

/** Runs until the returned function is called. */
export function startMusic(): () => void {
  clearInterval(timer);
  step = 0;
  const mine = (timer = setInterval(scheduleMusic, 50));
  return () => {
    clearInterval(mine);
    if (timer !== mine) return;
    timer = undefined;
    audio?.music.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.1);
  };
}

/** Faster music for the last seconds and sudden death. */
export const setTense = (value: boolean): void => {
  tense = value;
};

export const soundLevel = (): SoundLevel => level;
export const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** All sounds, then no music, then silence. */
export function nextLevel(): void {
  level = SOUND_LEVELS[(SOUND_LEVELS.indexOf(level) + 1) % SOUND_LEVELS.length]!;
  saveSound(level);
  if (level === "off") audio?.ctx.suspend().catch(() => {});
  else wake();
  play("hint");
  for (const listener of listeners) listener();
}
