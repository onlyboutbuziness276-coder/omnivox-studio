import { integratedLoudness } from '../analysis/loudness';
import { bandpass, createFilter, filterInPlace, highpass, highShelf, notch, peaking } from './biquad';

/** All effects modify the working buffer in place; the stored original is never passed in. */
type Values = Record<string, number>;

const db = (amplitude: number) => 20 * Math.log10(amplitude + 1e-9);
const amp = (decibels: number) => Math.pow(10, decibels / 20);
const smooth = (ms: number, sr: number) => Math.exp(-1 / ((ms / 1000) * sr));

export function hum(x: Float32Array, sr: number, v: Values): string {
  for (let h = 1; h <= 4; h++) filterInPlace(x, notch(v.frequency! * h, 25, sr));
  return `Notched ${v.frequency} Hz and three harmonics`;
}

export function gate(x: Float32Array, sr: number, v: Values): string {
  const look = Math.round(sr * 0.008);
  const detect = smooth(5, sr);
  const attack = smooth(3, sr);
  const release = smooth(v.release!, sr);
  const closed = amp(-v.range!);
  const hold = Math.round(sr * 0.08);
  let power = 0;
  let held = 0;
  let gain = 1;
  let attenuated = 0;
  for (let i = -look; i < x.length; i++) {
    const ahead = x[i + look] ?? 0; // not yet processed
    power = detect * power + (1 - detect) * ahead * ahead;
    if (10 * Math.log10(power + 1e-12) > v.threshold!) held = hold;
    else if (held > 0) held--;
    const target = held > 0 ? 1 : closed;
    const c = target > gain ? attack : release;
    gain = c * gain + (1 - c) * target;
    if (i < 0) continue;
    if (gain < 0.7) attenuated++;
    x[i] = x[i]! * gain;
  }
  return `Turned down ${Math.round((100 * attenuated) / x.length)}% of the recording`;
}

export function eq(x: Float32Array, sr: number, v: Values): string {
  filterInPlace(x, highpass(v.highpass!, Math.SQRT1_2, sr));
  if (v.lowMidGain) filterInPlace(x, peaking(v.lowMidFreq!, v.lowMidQ!, v.lowMidGain, sr));
  if (v.presenceGain) filterInPlace(x, peaking(v.presenceFreq!, v.presenceQ!, v.presenceGain, sr));
  if (v.airGain) filterInPlace(x, highShelf(10000, v.airGain, sr));
  return 'Filtered';
}

export function deess(x: Float32Array, sr: number, v: Values): string {
  const band = createFilter(bandpass(v.frequency!, 1.4, sr));
  const attack = smooth(1, sr);
  const release = smooth(60, sr);
  let bandPower = 0;
  let fullPower = 0;
  let reduction = 0;
  let most = 0;
  for (let i = 0; i < x.length; i++) {
    const input = x[i]!;
    const b = band(input);
    bandPower = 0.995 * bandPower + 0.005 * b * b;
    fullPower = 0.995 * fullPower + 0.005 * input * input;
    const over = fullPower > 1e-6 ? 10 * Math.log10((bandPower + 1e-12) / fullPower) - v.threshold! : 0;
    const target = Math.min(v.reduction!, Math.max(0, over * 2));
    const c = target > reduction ? attack : release;
    reduction = c * reduction + (1 - c) * target;
    most = Math.max(most, reduction);
    // Subtracting part of a 0 dB band-pass gives a cut centred on the sibilance.
    x[i] = input - (1 - amp(-reduction)) * b;
  }
  return most < 0.5 ? 'No sibilance crossed the trigger' : `Cut sibilance by up to ${most.toFixed(1)} dB`;
}

export function comp(x: Float32Array, sr: number, v: Values): string {
  const detect = smooth(8, sr);
  const attack = smooth(v.attack!, sr);
  const release = smooth(v.release!, sr);
  const knee = 6;
  const slope = 1 - 1 / v.ratio!;
  let power = 0;
  let reduction = 0;
  let most = 0;
  for (let i = 0; i < x.length; i++) {
    power = detect * power + (1 - detect) * x[i]! * x[i]!;
    const over = 10 * Math.log10(power + 1e-12) - v.threshold!;
    const target = over >= knee / 2 ? over * slope : over > -knee / 2 ? (slope * (over + knee / 2) ** 2) / (2 * knee) : 0;
    const c = target > reduction ? attack : release;
    reduction = c * reduction + (1 - c) * target;
    most = Math.max(most, reduction);
    x[i] = x[i]! * amp(-reduction);
  }
  return most < 0.5 ? 'Signal stayed below the threshold' : `Reduced peaks by up to ${most.toFixed(1)} dB`;
}

export function saturation(x: Float32Array, _sr: number, v: Values): string {
  const drive = amp(v.drive!);
  const mix = v.mix! / 100;
  // Scaled so a -12 dB signal keeps about the same level.
  const scale = 0.25 / Math.tanh(0.25 * drive);
  for (let i = 0; i < x.length; i++) x[i] = (1 - mix) * x[i]! + mix * scale * Math.tanh(drive * x[i]!);
  return 'Added harmonics';
}

export function delay(x: Float32Array, sr: number, v: Values): string {
  const line = new Float32Array(Math.max(1, Math.round((v.time! / 1000) * sr)));
  const feedback = v.feedback! / 100;
  const mix = v.mix! / 100;
  for (let i = 0, at = 0; i < x.length; i++, at = (at + 1) % line.length) {
    const echo = line[at]!;
    line[at] = x[i]! + echo * feedback;
    x[i] = x[i]! + echo * mix;
  }
  return 'Added echoes';
}

/** Schroeder/Freeverb design: parallel damped combs into series all-pass filters. */
export function reverb(x: Float32Array, sr: number, v: Values): string {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((n) => {
    const line = new Float32Array(Math.round((n * sr) / 44100));
    return { line, at: 0, low: 0, feedback: Math.pow(10, (-3 * line.length) / (v.decay! * sr)) };
  });
  const passes = [556, 441, 341, 225].map((n) => ({ line: new Float32Array(Math.round((n * sr) / 44100)), at: 0 }));
  const mix = v.mix! / 100;
  for (let i = 0; i < x.length; i++) {
    const input = x[i]!;
    let wet = 0;
    for (const c of combs) {
      const out = c.line[c.at]!;
      c.low = out * 0.75 + c.low * 0.25;
      c.line[c.at] = input + c.low * c.feedback;
      c.at = (c.at + 1) % c.line.length;
      wet += out;
    }
    wet *= 0.125;
    for (const a of passes) {
      const stored = a.line[a.at]!;
      a.line[a.at] = wet + stored * 0.5;
      a.at = (a.at + 1) % a.line.length;
      wet = stored - wet;
    }
    x[i] = input * (1 - mix * 0.5) + wet * mix;
  }
  return 'Added ambience';
}

/** Gain toward a target loudness, then a look-ahead peak limiter. */
export function output(x: Float32Array, sr: number, v: Values): string {
  const loudness = integratedLoudness(x, sr);
  const gainDb = loudness === null ? 0 : Math.min(18, Math.max(-24, v.target! - loudness));
  const gain = amp(gainDb);
  const ceiling = amp(v.ceiling!);
  const needed = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    x[i] = x[i]! * gain;
    needed[i] = Math.min(1, ceiling / (Math.abs(x[i]!) + 1e-12));
  }
  const attack = smooth(1.5, sr);
  const release = smooth(80, sr);
  for (let i = x.length - 2; i >= 0; i--) needed[i] = Math.min(needed[i]!, 1 - attack * (1 - needed[i + 1]!));
  let g = 1;
  let most = 0;
  for (let i = 0; i < x.length; i++) {
    g = Math.min(needed[i]!, 1 - release * (1 - g));
    most = Math.max(most, -db(g));
    x[i] = x[i]! * g;
  }
  return `Gain ${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB${most > 0.1 ? `, limited peaks by ${most.toFixed(1)} dB` : ''}`;
}
