/**
 * Sounds for the ticket printer (button click, printing, tearing), generated
 * with Web Audio so there are no audio files to download.
 *
 * Browsers only allow sound after a tap, so call `unlockTicketSounds()`
 * directly inside the click handler before playing anything.
 */

/** Length of the printing animation (`referPrint` in globals.css). */
const PRINT_SECONDS = 1.8;

/** When the paper is moving in `referPrint`, as fractions of its length. */
const PRINT_STEPS: [start: number, end: number][] = [
  [0, 0.16],
  [0.22, 0.4],
  [0.46, 0.64],
  [0.7, 1],
];

const TEAR_SECONDS = 0.45;

let context: AudioContext | null = null;
let stopCurrent: (() => void) | null = null;

export function unlockTicketSounds(): void {
  try {
    context ??= new AudioContext();
    if (context.state !== "running") void context.resume().catch(() => undefined);
  } catch {
    // No Web Audio: the ticket simply prints silently.
  }
}

/** Mono buffer filled sample by sample; `make` gets the time in seconds. */
function makeBuffer(ctx: BaseAudioContext, seconds: number, make: (time: number) => number): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i += 1) samples[i] = make(i / ctx.sampleRate);
  return buffer;
}

const noise = () => Math.random() * 2 - 1;

function clickBuffer(ctx: BaseAudioContext) {
  return makeBuffer(ctx, 0.09, (t) => {
    const snap = noise() * Math.exp(-t * 420) * 0.35;
    const thud = Math.sin(2 * Math.PI * 170 * t) * Math.exp(-t * 60) * 0.5;
    return snap + thud;
  });
}

/** Motor hum + print-head buzz, only while the paper is moving. */
function printBuffer(ctx: BaseAudioContext) {
  return makeBuffer(ctx, PRINT_SECONDS, (t) => {
    const step = PRINT_STEPS.find(([start, end]) => t >= start * PRINT_SECONDS && t < end * PRINT_SECONDS);
    if (!step) return 0;
    const sinceStart = t - step[0] * PRINT_SECONDS;
    const untilEnd = step[1] * PRINT_SECONDS - t;
    const envelope = Math.min(1, sinceStart / 0.012, untilEnd / 0.03);
    const motor = Math.sin(2 * Math.PI * 210 * t) + 0.5 * Math.sin(2 * Math.PI * 420 * t) + 0.3 * Math.sin(2 * Math.PI * 1260 * t);
    const strike = Math.exp(-((t * 62) % 1) * 5);
    return envelope * (motor * 0.13 + noise() * strike * 0.55);
  });
}

/** Paper fibres giving way: fast random crackle that speeds up, then a snap. */
function tearBuffer(ctx: BaseAudioContext) {
  let fibre = 0;
  return makeBuffer(ctx, TEAR_SECONDS, (t) => {
    const progress = t / TEAR_SECONDS;
    if (Math.random() < (250 + 900 * progress) / ctx.sampleRate) fibre = 0.4 + Math.random() * 0.6;
    fibre *= Math.exp(-900 / ctx.sampleRate);
    const envelope = Math.min(1, t / 0.02) * (0.45 + 0.55 * progress) * Math.min(1, (1 - progress) / 0.12);
    return noise() * (0.2 + fibre) * envelope;
  });
}

function play(
  make: (ctx: BaseAudioContext) => AudioBuffer,
  volume: number,
  filter: { type: BiquadFilterType; frequency: number }
): void {
  stopTicketSounds();
  if (!context) return;
  try {
    const source = context.createBufferSource();
    source.buffer = make(context);
    const tone = context.createBiquadFilter();
    tone.type = filter.type;
    tone.frequency.value = filter.frequency;
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(tone).connect(gain).connect(context.destination);
    source.start();
    stopCurrent = () => source.stop();
  } catch {
    // Sound is a bonus; never interrupt the printing.
  }
}

export function stopTicketSounds(): void {
  stopCurrent?.();
  stopCurrent = null;
}

export const playButtonClick = () => play(clickBuffer, 0.5, { type: "lowpass", frequency: 5000 });
export const playPrinting = () => play(printBuffer, 0.4, { type: "lowpass", frequency: 4200 });
export const playTearing = () => play(tearBuffer, 0.6, { type: "highpass", frequency: 1100 });
