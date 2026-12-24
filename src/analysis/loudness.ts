/** Integrated loudness (LUFS) of a mono signal, following ITU-R BS.1770. */
export function integratedLoudness(x: Float32Array, sampleRate: number): number | null {
  const block = Math.round(0.4 * sampleRate);
  const hop = Math.round(0.1 * sampleRate);
  if (x.length < block) return null;

  // K-weighting: high shelf, then high-pass, with coefficients for any sample rate.
  const shelfK = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
  const shelfQ = 0.7071752369554196;
  const vh = Math.pow(10, 3.999843853973347 / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0 = 1 + shelfK / shelfQ + shelfK * shelfK;
  const shelf = [
    (vh + (vb * shelfK) / shelfQ + shelfK * shelfK) / a0,
    (2 * (shelfK * shelfK - vh)) / a0,
    (vh - (vb * shelfK) / shelfQ + shelfK * shelfK) / a0,
    (2 * (shelfK * shelfK - 1)) / a0,
    (1 - shelfK / shelfQ + shelfK * shelfK) / a0,
  ] as const;
  const hpK = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
  const hpQ = 0.5003270373238773;
  const h0 = 1 + hpK / hpQ + hpK * hpK;
  const highpass = [1, -2, 1, (2 * (hpK * hpK - 1)) / h0, (1 - hpK / hpQ + hpK * hpK) / h0] as const;

  const weighted = Float32Array.from(x);
  for (const [b0, b1, b2, a1, a2] of [shelf, highpass]) {
    let z1 = 0;
    let z2 = 0;
    for (let i = 0; i < weighted.length; i++) {
      const input = weighted[i]!;
      const out = b0 * input + z1;
      z1 = b1 * input - a1 * out + z2;
      z2 = b2 * input - a2 * out;
      weighted[i] = out;
    }
  }

  const powers: number[] = [];
  for (let start = 0; start + block <= weighted.length; start += hop) {
    let sum = 0;
    for (let i = start; i < start + block; i++) sum += weighted[i]! * weighted[i]!;
    powers.push(sum / block);
  }
  const lufs = (power: number) => -0.691 + 10 * Math.log10(power);
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const audible = powers.filter((p) => p > 0 && lufs(p) > -70);
  if (audible.length === 0) return null;
  const gate = lufs(mean(audible)) - 10;
  return lufs(mean(audible.filter((p) => lufs(p) > gate)));
}
