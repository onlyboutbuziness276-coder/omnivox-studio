/** Biquad filters from the Audio EQ Cookbook (R. Bristow-Johnson). */
export type Coefficients = [number, number, number, number, number];

function normalise(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Coefficients {
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

function angle(freq: number, q: number, sampleRate: number) {
  const w = (2 * Math.PI * Math.min(freq, sampleRate * 0.45)) / sampleRate;
  return { cos: Math.cos(w), alpha: Math.sin(w) / (2 * q) };
}

export function highpass(freq: number, q: number, sr: number): Coefficients {
  const { cos, alpha } = angle(freq, q, sr);
  return normalise((1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
}

export function lowpass(freq: number, q: number, sr: number): Coefficients {
  const { cos, alpha } = angle(freq, q, sr);
  return normalise((1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
}

export function peaking(freq: number, q: number, gainDb: number, sr: number): Coefficients {
  const { cos, alpha } = angle(freq, q, sr);
  const a = Math.pow(10, gainDb / 40);
  return normalise(1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a);
}

export function highShelf(freq: number, gainDb: number, sr: number): Coefficients {
  const { cos, alpha } = angle(freq, Math.SQRT1_2, sr);
  const a = Math.pow(10, gainDb / 40);
  const s = 2 * Math.sqrt(a) * alpha;
  return normalise(
    a * (a + 1 + (a - 1) * cos + s), -2 * a * (a - 1 + (a + 1) * cos), a * (a + 1 + (a - 1) * cos - s),
    a + 1 - (a - 1) * cos + s, 2 * (a - 1 - (a + 1) * cos), a + 1 - (a - 1) * cos - s,
  );
}

export function notch(freq: number, q: number, sr: number): Coefficients {
  const { cos, alpha } = angle(freq, q, sr);
  return normalise(1, -2 * cos, 1, 1 + alpha, -2 * cos, 1 - alpha);
}

/** Band-pass with 0 dB gain at the centre. */
export function bandpass(freq: number, q: number, sr: number): Coefficients {
  const { cos, alpha } = angle(freq, q, sr);
  return normalise(alpha, 0, -alpha, 1 + alpha, -2 * cos, 1 - alpha);
}

export function createFilter([b0, b1, b2, a1, a2]: Coefficients): (input: number) => number {
  let z1 = 0;
  let z2 = 0;
  return (input) => {
    const out = b0 * input + z1;
    z1 = b1 * input - a1 * out + z2;
    z2 = b2 * input - a2 * out;
    return out;
  };
}

export function filterInPlace(x: Float32Array, coefficients: Coefficients): void {
  const run = createFilter(coefficients);
  for (let i = 0; i < x.length; i++) x[i] = run(x[i]!);
}
