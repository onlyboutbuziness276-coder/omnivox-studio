import { percentile, rms, toDb } from '../analysis/dsp';
import { createFilter, highpass } from './biquad';

/**
 * Voice focus: finds voiced (pitched) speech or singing and turns everything else down.
 * Each voiced stretch is padded so consonants and breaths next to it are kept.
 * Returns null, leaving the audio unchanged, when no clear voice is found.
 */
export function isolate(x: Float32Array, sr: number, v: Record<string, number>): string | null {
  // A band-limited, downsampled copy is enough to detect pitch.
  const factor = Math.max(1, Math.round(sr / 8000));
  const rate = sr / factor;
  const hp = createFilter(highpass(90, Math.SQRT1_2, sr));
  const down = new Float32Array(Math.floor(x.length / factor));
  for (let i = 0; i < down.length; i++) {
    let sum = 0;
    for (let k = 0; k < factor; k++) sum += hp(x[i * factor + k]!);
    down[i] = sum / factor;
  }

  const hopSeconds = 0.01;
  const hop = Math.round(sr * hopSeconds);
  const size = Math.round(rate * 0.03);
  const minLag = Math.floor(rate / 800);
  const maxLag = Math.ceil(rate / 70);
  const frames = Math.ceil(x.length / hop);
  const levels: number[] = [];
  for (let f = 0; f < frames; f++) levels.push(toDb(rms(x, f * hop, Math.min(x.length, (f + 1) * hop))));
  const quietest = percentile(levels, 95) - 40;

  const voiced = new Uint8Array(frames);
  for (let f = 0; f < frames; f++) {
    if (levels[f]! < quietest) continue;
    const start = Math.floor((f * hop) / factor);
    if (start + size + maxLag >= down.length) break;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let cross = 0;
      let a = 0;
      let b = 0;
      for (let i = start; i < start + size; i++) {
        cross += down[i]! * down[i + lag]!;
        a += down[i]! * down[i]!;
        b += down[i + lag]! * down[i + lag]!;
      }
      if (cross > 0.6 * Math.sqrt(a * b)) {
        voiced[f] = 1;
        break;
      }
    }
  }

  // Ignore blips shorter than 60 ms, then keep padding around real voice.
  const keep = new Uint8Array(frames);
  const before = Math.round(0.15 / hopSeconds);
  const after = Math.round(0.25 / hopSeconds);
  let found = 0;
  for (let f = 0; f < frames; ) {
    if (!voiced[f]) {
      f++;
      continue;
    }
    let end = f;
    while (end < frames && voiced[end]) end++;
    if (end - f >= 6) {
      found += end - f;
      keep.fill(1, Math.max(0, f - before), Math.min(frames, end + after));
    }
    f = end;
  }
  if (found * hopSeconds < 0.3) return null;

  const closed = Math.pow(10, -v.range! / 20);
  const open = Math.exp(-1 / (0.008 * sr));
  const close = Math.exp(-1 / (0.06 * sr));
  let gain = keep[0] ? 1 : closed;
  let removed = 0;
  for (let i = 0; i < x.length; i++) {
    const target = keep[Math.floor(i / hop)] ? 1 : closed;
    const c = target > gain ? open : close;
    gain = c * gain + (1 - c) * target;
    if (target < 1) removed++;
    x[i] = x[i]! * gain;
  }
  return `Turned down ${Math.round((100 * removed) / x.length)}% of the recording (non-voice parts) by ${v.range} dB`;
}
