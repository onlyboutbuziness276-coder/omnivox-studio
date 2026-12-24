import { fft, rms, toDb } from '../analysis/dsp';

const SIZE = 2048;
const HOP = SIZE / 4;

/**
 * Spectral noise reduction. Learns the noise spectrum from the quiet gaps, then applies a
 * decision-directed Wiener gain to each frequency bin. Best for steady noise (fans, hiss, AC).
 * Returns null when the recording has no quiet stretch to learn from.
 */
export function denoise(x: Float32Array, noiseFloorDb: number, reductionDb: number, strength = 1): Float32Array | null {
  const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const load = (start: number) => {
    for (let i = 0; i < SIZE; i++) {
      re[i] = (x[start + i] ?? 0) * window[i]!;
      im[i] = 0;
    }
    fft(re, im);
  };
  const bins = SIZE / 2 + 1;

  const noise = new Float64Array(bins);
  let count = 0;
  for (let start = 0; start + SIZE <= x.length && count < 400; start += HOP) {
    const level = toDb(rms(x, start, start + SIZE));
    // Skip digital silence, which says nothing about the real background.
    if (level <= -119 || level > noiseFloorDb + 3) continue;
    load(start);
    for (let k = 0; k < bins; k++) noise[k]! += re[k]! * re[k]! + im[k]! * im[k]!;
    count++;
  }
  if (count < 4) return null;
  for (let k = 0; k < bins; k++) noise[k] = noise[k]! / count + 1e-12;

  const output = new Float32Array(x.length);
  const floor = Math.pow(10, -reductionDb / 20);
  const previous = new Float64Array(bins);
  const gains = new Float64Array(bins);
  // Sum of squared Hann windows at 75% overlap.
  const scale = 1 / 1.5;
  for (let start = -SIZE + HOP; start < x.length; start += HOP) {
    load(start);
    for (let k = 0; k < bins; k++) {
      const posterior = (re[k]! * re[k]! + im[k]! * im[k]!) / (noise[k]! * strength);
      const prior = 0.98 * previous[k]! + 0.02 * Math.max(posterior - 1, 0);
      const gain = Math.max(floor, prior / (1 + prior));
      gains[k] = gain;
      previous[k] = gain * gain * posterior;
    }
    for (let k = 0; k < SIZE; k++) {
      const gain = gains[k < bins ? k : SIZE - k]!;
      re[k] = re[k]! * gain;
      im[k] = -im[k]! * gain; // conjugate, so a forward FFT inverts
    }
    fft(re, im);
    for (let i = 0; i < SIZE; i++) {
      const j = start + i;
      if (j >= 0 && j < output.length) output[j]! += (re[i]! / SIZE) * window[i]! * scale;
    }
  }
  return output;
}
