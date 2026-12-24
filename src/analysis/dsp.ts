export const toDb = (amplitude: number) => (amplitude > 1e-6 ? 20 * Math.log10(amplitude) : -120);

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.round((p / 100) * (sorted.length - 1))]!;
}

export function rms(x: Float32Array, start = 0, end = x.length): number {
  let sum = 0;
  for (let i = start; i < end; i++) sum += x[i]! * x[i]!;
  return Math.sqrt(sum / Math.max(1, end - start));
}

const twiddles = new Map<number, [Float64Array, Float64Array]>();

/** Cosine and sine tables, computed once per FFT size. */
function tables(size: number): [Float64Array, Float64Array] {
  let found = twiddles.get(size);
  if (!found) {
    found = [
      Float64Array.from({ length: size / 2 }, (_, k) => Math.cos((-2 * Math.PI * k) / size)),
      Float64Array.from({ length: size / 2 }, (_, k) => Math.sin((-2 * Math.PI * k) / size)),
    ];
    twiddles.set(size, found);
  }
  return found;
}

/** In-place radix-2 FFT. Length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const size = re.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  const [cos, sin] = tables(size);
  for (let len = 2; len <= size; len <<= 1) {
    const stride = size / len;
    for (let k = 0; k < len / 2; k++) {
      const wr = cos[k * stride]!;
      const wi = sin[k * stride]!;
      for (let a = k; a < size; a += len) {
        const b = a + len / 2;
        const tr = re[b]! * wr - im[b]! * wi;
        const ti = re[b]! * wi + im[b]! * wr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
      }
    }
  }
}

/** Power spectrum of a Hann-windowed block. `size` must be a power of two. */
export function powerSpectrum(x: Float32Array, start: number, size: number): Float64Array {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    re[i] = (x[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  }
  fft(re, im);
  const power = new Float64Array(size / 2);
  for (let i = 0; i < size / 2; i++) power[i] = re[i]! * re[i]! + im[i]! * im[i]!;
  return power;
}
