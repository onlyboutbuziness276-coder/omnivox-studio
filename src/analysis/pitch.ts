import { percentile } from './dsp';

export interface PitchResult {
  lowHz: number;
  medianHz: number;
  highHz: number;
  /** Typical wobble within held notes, in cents (includes vibrato). */
  stabilityCents: number | null;
}

const HOP_SECONDS = 0.03;

/** Monophonic pitch tracking with the YIN method on a downsampled copy. */
export function analyzePitch(
  x: Float32Array,
  sampleRate: number,
  gate: number,
  onProgress: (fraction: number) => void = () => {},
): PitchResult | null {
  // Box-filter decimation to about 12 kHz; enough for a 60–1000 Hz search.
  const factor = Math.max(1, Math.round(sampleRate / 12000));
  const rate = sampleRate / factor;
  const down = new Float32Array(Math.floor(x.length / factor));
  for (let i = 0; i < down.length; i++) {
    let sum = 0;
    for (let k = 0; k < factor; k++) sum += x[i * factor + k]!;
    down[i] = sum / factor;
  }

  const minTau = Math.floor(rate / 1000);
  const maxTau = Math.ceil(rate / 60);
  const window = Math.round(rate * 0.04);
  const hop = Math.round(rate * HOP_SECONDS);
  const track: (number | null)[] = [];
  const diff = new Float64Array(maxTau + 2);

  for (let start = 0, frame = 0; start + window + maxTau + 1 < down.length; start += hop, frame++) {
    if (frame % 200 === 0) onProgress(start / down.length);
    let energy = 0;
    for (let i = start; i < start + window; i++) energy += down[i]! * down[i]!;
    if (Math.sqrt(energy / window) < gate) {
      track.push(null);
      continue;
    }
    let running = 0;
    diff[0] = 1;
    for (let tau = 1; tau <= maxTau + 1; tau++) {
      let sum = 0;
      for (let i = start; i < start + window; i++) {
        const d = down[i]! - down[i + tau]!;
        sum += d * d;
      }
      running += sum;
      diff[tau] = running > 0 ? (sum * tau) / running : 1;
    }
    let found: number | null = null;
    for (let tau = Math.max(2, minTau); tau <= maxTau; tau++) {
      if (diff[tau]! < 0.15) {
        while (tau < maxTau && diff[tau + 1]! < diff[tau]!) tau++;
        const a = diff[tau - 1]!;
        const b = diff[tau]!;
        const c = diff[tau + 1]!;
        const bend = a - 2 * b + c;
        found = rate / (tau + (bend !== 0 ? (0.5 * (a - c)) / bend : 0));
        break;
      }
    }
    track.push(found);
  }

  const voiced = track.filter((f): f is number => f !== null);
  // Under half a second of clear pitch is not enough to report.
  if (voiced.length * HOP_SECONDS < 0.5) return null;

  // Held notes: at least 0.25 s staying within 0.7 semitones of the note's average.
  const deviations: number[] = [];
  let note: number[] = [];
  const closeNote = () => {
    if (note.length * HOP_SECONDS >= 0.25) {
      const mean = note.reduce((a, b) => a + b, 0) / note.length;
      deviations.push(Math.sqrt(note.reduce((a, b) => a + (b - mean) ** 2, 0) / note.length));
    }
    note = [];
  };
  for (const f of track) {
    if (f === null) {
      closeNote();
      continue;
    }
    const cents = 1200 * Math.log2(f / 440);
    if (note.length && Math.abs(cents - note.reduce((a, b) => a + b, 0) / note.length) > 70) closeNote();
    note.push(cents);
  }
  closeNote();

  return {
    lowHz: percentile(voiced, 5),
    medianHz: percentile(voiced, 50),
    highHz: percentile(voiced, 95),
    stabilityCents: deviations.length ? percentile(deviations, 50) : null,
  };
}
