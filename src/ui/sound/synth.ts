/** All sounds are made here from oscillators and noise, so there are no audio files. */

export type SoundName =
  | "correct" | "wrong" | "hint" | "taken" | "rival" | "rivalDone" | "round" | "sudden" | "tick" | "reveal" | "miss"
  | "victory" | "finish";

/** Frequency of a MIDI note. 60 is middle C. */
const hz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

interface Tone {
  note: number;
  /** Seconds after the start of the sound. */
  at?: number;
  length: number;
  volume: number;
  wave?: OscillatorType;
  /** Slides to this note. */
  to?: number;
  /** Cuts everything above this frequency, for a softer sound. */
  soften?: number;
}

function tone(ctx: BaseAudioContext, out: AudioNode, start: number, options: Tone): void {
  const { note, at = 0, length, volume, wave = "sine", to, soften } = options;
  const t = start + at;
  const oscillator = ctx.createOscillator();
  oscillator.type = wave;
  oscillator.frequency.setValueAtTime(hz(note), t);
  if (to !== undefined) oscillator.frequency.exponentialRampToValueAtTime(hz(to), t + length);
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0.0001, t);
  envelope.gain.exponentialRampToValueAtTime(volume, t + 0.008);
  envelope.gain.exponentialRampToValueAtTime(0.0001, t + length);
  oscillator.connect(envelope);
  if (soften) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = soften;
    envelope.connect(filter).connect(out);
  } else envelope.connect(out);
  oscillator.start(t);
  oscillator.stop(t + length + 0.02);
}

/** A mallet hit: the note and a short bright overtone. */
function bell(ctx: BaseAudioContext, out: AudioNode, start: number, note: number, at: number, volume: number, length = 0.45) {
  tone(ctx, out, start, { note, at, length, volume });
  tone(ctx, out, start, { note: note + 24, at, length: length / 4, volume: volume * 0.35 });
}

const noises = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext, out: AudioNode, t: number, length: number, volume: number, above: number): void {
  let buffer = noises.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noises.set(ctx, buffer);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = above;
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(volume, t);
  envelope.gain.exponentialRampToValueAtTime(0.0001, t + length);
  source.connect(filter).connect(envelope).connect(out);
  source.start(t);
  source.stop(t + length);
}

const drum = (ctx: BaseAudioContext, out: AudioNode, start: number, at: number, volume: number) =>
  tone(ctx, out, start, { note: 48, to: 28, at, length: 0.18, volume });

/** Climbs with every right answer in a row. */
const STREAK = [72, 74, 76, 79, 81, 84, 86, 88];
export const MAX_STREAK = STREAK.length - 1;

/** `step` is the streak for "correct" and the seconds left for "tick". */
export function playSound(ctx: BaseAudioContext, out: AudioNode, t: number, name: SoundName, step = 0): void {
  const add = (options: Tone) => tone(ctx, out, t, options);
  const ring = (note: number, at: number, volume = 0.3, length?: number) => bell(ctx, out, t, note, at, volume, length);
  switch (name) {
    case "correct": {
      const note = STREAK[Math.min(step, MAX_STREAK)]!;
      ring(note, 0);
      ring(note + 7, 0.08, 0.3, 0.6);
      if (step >= 3) ring(note + 12, 0.16, 0.25, 0.7);
      return;
    }
    case "wrong":
      add({ note: 55, to: 53, length: 0.16, volume: 0.35, wave: "triangle" });
      add({ note: 50, to: 46, at: 0.14, length: 0.28, volume: 0.35, wave: "triangle" });
      return;
    case "hint":
      add({ note: 67, to: 64, length: 0.09, volume: 0.25, wave: "triangle" });
      return;
    case "taken":
      add({ note: 64, length: 0.09, volume: 0.16, wave: "square", soften: 1400 });
      add({ note: 58, at: 0.1, length: 0.2, volume: 0.16, wave: "square", soften: 1200 });
      return;
    case "rival":
      add({ note: 69, length: 0.1, volume: 0.16, wave: "triangle" });
      add({ note: 65, at: 0.07, length: 0.16, volume: 0.16, wave: "triangle" });
      return;
    case "rivalDone":
      add({ note: 60, to: 74, length: 0.11, volume: 0.2 });
      return;
    case "round":
      [67, 72, 76].forEach((note, i) => ring(note, i * 0.08, 0.2));
      noise(ctx, out, t, 0.2, 0.05, 5000);
      return;
    case "sudden":
      [0, 0.18, 0.36].forEach((at) => drum(ctx, out, t, at, 0.6));
      [57, 60, 64, 69].forEach((note, i) =>
        add({ note, at: 0.36 + i * 0.07, length: 0.7, volume: 0.13, wave: "sawtooth", soften: 1800 }));
      return;
    case "tick":
      add({ note: 84 + (5 - step), length: 0.06, volume: 0.22, wave: "triangle" });
      if (step <= 3) drum(ctx, out, t, 0, 0.35);
      return;
    case "reveal":
      [72, 76, 79, 84].forEach((note, i) => ring(note, i * 0.07, 0.22, 0.7));
      return;
    case "miss":
      add({ note: 64, length: 0.2, volume: 0.24, wave: "triangle" });
      add({ note: 62, at: 0.17, length: 0.2, volume: 0.24, wave: "triangle" });
      add({ note: 60, to: 57, at: 0.34, length: 0.45, volume: 0.24, wave: "triangle" });
      return;
    case "victory": {
      const brass = (note: number, at: number, length: number) =>
        add({ note, at, length, volume: 0.14, wave: "sawtooth", soften: 2400 });
      [0, 0.14, 0.28].forEach((at) => [67, 71, 74].forEach((note) => brass(note, at, 0.16)));
      [72, 76, 79].forEach((note) => brass(note, 0.44, 0.45));
      [74, 77, 81].forEach((note) => brass(note, 0.8, 0.3));
      [72, 76, 79, 84].forEach((note) => brass(note, 1.08, 1.4));
      [84, 88, 91, 96, 100].forEach((note, i) => ring(note, 1.12 + i * 0.08, 0.14, 0.9));
      [0, 0.44, 1.08].forEach((at) => drum(ctx, out, t, at, 0.5));
      noise(ctx, out, t + 1.08, 1.2, 0.08, 6000);
      return;
    }
    case "finish":
      [[65, 69, 72], [67, 71, 74], [72, 76, 79]].forEach((chord, i) =>
        chord.forEach((note, j) => ring(note, i * 0.28 + j * 0.03, 0.16, i === 2 ? 1.2 : 0.5)));
  }
}

/* Background music: a bouncy loop of eight bars, two steps per beat. */
const CHORDS = [[60, 64, 67], [57, 60, 64], [65, 69, 72], [67, 71, 74]];
const ARPEGGIO = [0, 2, 1, 2, 0, 2, 1, 2];
const BASS = new Set([0, 3, 6]);
const REST = 0;
const TUNE = [
  76, REST, 79, REST, 76, 74, 72, REST, 72, REST, 74, 76, REST, REST, REST, REST,
  81, REST, 79, REST, 77, REST, 76, 77, 79, REST, 74, REST, REST, REST, REST, REST,
  76, REST, 79, REST, 84, 83, 79, REST, 76, REST, 72, 76, REST, REST, REST, REST,
  77, 79, 81, REST, 84, REST, 81, REST, 79, 81, 83, REST, 86, REST, REST, REST,
];

export const stepLength = (tense: boolean): number => 60 / (tense ? 144 : 116) / 2;

/** One step of the music. When tense it is faster and has drums on every beat. */
export function playMusicStep(ctx: BaseAudioContext, out: AudioNode, t: number, step: number, tense: boolean): void {
  const chord = CHORDS[Math.floor(step / 8) % CHORDS.length]!;
  const beat = step % 8;
  if (BASS.has(beat)) tone(ctx, out, t, { note: chord[0]! - 24, length: 0.3, volume: 0.5, wave: "triangle" });
  tone(ctx, out, t, { note: chord[ARPEGGIO[beat]!]!, length: 0.16, volume: 0.16, wave: "triangle" });
  const note = TUNE[step % TUNE.length];
  if (note) bell(ctx, out, t, note, 0, 0.22, 0.35);
  if (tense ? beat % 2 === 0 : beat % 4 === 0) drum(ctx, out, t, 0, tense ? 0.6 : 0.4);
  if (tense || beat % 2 === 1) noise(ctx, out, t, 0.04, 0.1, 7000);
}
