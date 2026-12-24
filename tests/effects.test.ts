import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/analysis/analyze';
import { powerSpectrum, rms, toDb } from '../src/analysis/dsp';
import { integratedLoudness } from '../src/analysis/loudness';
import { encodeWav } from '../src/audio/wav';
import { denoise } from '../src/dsp/denoise';
import * as fx from '../src/dsp/effects';
import { render } from '../src/dsp/render';
import { isolate } from '../src/dsp/isolate';
import { applyPreset, autoSettings, EFFECTS, PRESETS } from '../src/dsp/settings';

const SR = 48000;
const make = (seconds: number, f: (t: number) => number) =>
  Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => f(i / SR));
const sine = (hz: number, amp: number) => (t: number) => amp * Math.sin(2 * Math.PI * hz * t);
function noise(amp: number) {
  let seed = 1;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return amp * ((seed / 2147483647) * 2 - 1);
  };
}
const level = (x: Float32Array, from: number, to: number) => toDb(rms(x, Math.round(from * SR), Math.round(to * SR)));
/** Level of one frequency, in dB relative to an arbitrary reference. */
const at = (x: Float32Array, hz: number, from = 0.5) =>
  10 * Math.log10(powerSpectrum(x, Math.round(from * SR), 16384)[Math.round((hz * 16384) / SR)]! + 1e-20);
/** Gain an effect gives a steady tone. */
function response(hz: number, run: (x: Float32Array) => void) {
  const x = make(2, sine(hz, 0.25));
  const before = level(x, 1, 2);
  run(x);
  return level(x, 1, 2) - before;
}

const eqValues = { highpass: 80, lowMidFreq: 350, lowMidGain: 0, lowMidQ: 1, presenceFreq: 3000, presenceGain: 0, presenceQ: 1, airGain: 0 };

test('EQ changes the chosen frequencies', () => {
  const run = (x: Float32Array) => void fx.eq(x, SR, { ...eqValues, presenceGain: 6 });
  assert.ok(Math.abs(response(3000, run) - 6) < 0.3);
  assert.ok(response(40, run) < -10);
  assert.ok(Math.abs(response(600, run)) < 1);
});

test('compressor narrows the gap between quiet and loud', () => {
  const x = make(4, (t) => sine(220, t < 2 ? 0.05 : 0.5)(t));
  fx.comp(x, SR, { threshold: -24, ratio: 4, attack: 10, release: 100 });
  const gap = level(x, 3, 4) - level(x, 1, 2);
  assert.ok(gap > 6 && gap < 12, `20 dB became ${gap}`);
});

test('de-esser cuts sibilance and leaves the voice', () => {
  const x = make(2, (t) => (t < 1 ? sine(220, 0.3)(t) : sine(6500, 0.3)(t)));
  const before = Float32Array.from(x);
  fx.deess(x, SR, { frequency: 6500, threshold: -8, reduction: 6 });
  assert.ok(Math.abs(level(x, 0.3, 1) - level(before, 0.3, 1)) < 0.1);
  assert.ok(Math.abs(level(x, 1.3, 2) - level(before, 1.3, 2) + 6) < 0.5);
});

test('noise reduction lowers the background and keeps the tone', () => {
  const hiss = noise(0.01);
  const x = make(6, (t) => (Math.floor(t) % 2 === 0 ? sine(440, 0.3)(t) : 0) + hiss());
  const floor = level(x, 1.2, 1.8);
  const y = denoise(x, floor, 15)!;
  assert.ok(level(y, 3.2, 3.8) < floor - 10, `${floor} -> ${level(y, 3.2, 3.8)}`);
  assert.ok(Math.abs(level(y, 2.2, 2.8) - level(x, 2.2, 2.8)) < 0.5);
  assert.equal(y.length, x.length);
});

test('noise reduction with no reduction reconstructs the audio', () => {
  const x = make(2, (t) => (t < 1 ? 0.01 * Math.sin(5000 * t) : sine(440, 0.3)(t)));
  const y = denoise(x, level(x, 0, 1), 0)!;
  for (let i = 0; i < x.length; i += 97) assert.ok(Math.abs(x[i]! - y[i]!) < 1e-4);
});

test('gate turns down gaps only', () => {
  const x = make(4, (t) => (t < 2 ? sine(220, 0.3)(t) : sine(220, 0.001)(t)));
  const before = Float32Array.from(x);
  fx.gate(x, SR, { threshold: -45, range: 12, release: 100 });
  assert.ok(Math.abs(level(x, 0.5, 2) - level(before, 0.5, 2)) < 0.1);
  assert.ok(Math.abs(level(x, 3, 4) - level(before, 3, 4) + 12) < 0.5);
});

test('hum filter removes mains tone', () => {
  assert.ok(response(60, (x) => void fx.hum(x, SR, { frequency: 60 })) < -25);
  assert.ok(Math.abs(response(330, (x) => void fx.hum(x, SR, { frequency: 60 }))) < 0.5);
});

test('saturation adds a third harmonic', () => {
  const x = make(2, sine(1000, 0.3));
  const before = at(x, 3000);
  fx.saturation(x, SR, { drive: 12, mix: 100 });
  assert.ok(at(x, 3000) - before > 40);
});

test('delay produces echoes at the set time', () => {
  const x = new Float32Array(SR);
  x[0] = 1;
  fx.delay(x, SR, { time: 250, feedback: 50, mix: 40 });
  assert.ok(Math.abs(x[12000]! - 0.4) < 1e-6);
  assert.ok(Math.abs(x[24000]! - 0.2) < 1e-6);
});

test('reverb leaves a tail that lasts longer with more decay', () => {
  const tail = (decay: number) => {
    const x = new Float32Array(SR * 3);
    x[0] = 1;
    fx.reverb(x, SR, { decay, mix: 40 });
    return level(x, 0.8, 1.2);
  };
  assert.ok(tail(2) > -90);
  assert.ok(tail(2) > tail(0.5) + 20);
});

test('output stage reaches the target and respects the ceiling', () => {
  const quiet = make(3, sine(997, 0.05));
  fx.output(quiet, SR, { target: -16, ceiling: -1 });
  assert.ok(Math.abs(integratedLoudness(quiet, SR)! + 16) < 0.3);
  const spiky = make(3, (t) => sine(997, 0.05)(t) + (t % 1 < 0.001 ? 0.8 : 0));
  fx.output(spiky, SR, { target: -16, ceiling: -1 });
  assert.ok(spiky.every((s) => Math.abs(s) <= Math.pow(10, -1 / 20) + 1e-6));
});

test('automatic mix changes a noisy recording and leaves the input alone', () => {
  const hiss = noise(0.01);
  const x = make(8, (t) => (Math.floor(t) % 2 === 0 ? sine(220, t < 4 ? 0.08 : 0.4)(t) : 0) + sine(60, 0.008)(t) + hiss());
  const copy = Float32Array.from(x);
  const analysis = analyze(x, SR);
  const settings = autoSettings(analysis);
  const out = render(x, SR, analysis, settings);
  assert.deepEqual(x, copy);
  for (const id of ['denoise', 'hum', 'isolate', 'eq', 'comp', 'output'] as const) assert.ok(out.applied[id], id);
  const snr = (y: Float32Array) => level(y, 4.2, 4.8) - level(y, 5.2, 5.8);
  assert.ok(snr(out.samples) > snr(x) + 10, `${snr(x)} -> ${snr(out.samples)}`);
});

test('with everything off the audio is identical and nothing is reported', () => {
  const x = make(2, sine(220, 0.3));
  const analysis = analyze(x, SR);
  const settings = autoSettings(analysis);
  for (const { id } of EFFECTS) settings[id].enabled = false;
  const out = render(x, SR, analysis, settings);
  assert.deepEqual(out.samples, x);
  assert.deepEqual(out.applied, {});
});

test('WAV header and samples', () => {
  const view = new DataView(encodeWav(make(1, sine(220, 0.5)), SR));
  assert.equal(view.byteLength, 44 + SR * 2);
  assert.equal(view.getUint32(24, true), SR);
  assert.ok(Math.abs(view.getInt16(44 + 2 * 55, true) / 32767 - sine(220, 0.5)(55 / SR)) < 0.001);
});

/** A pitched, harmonic-rich stand-in for a sung note. */
const voiceLike = (t: number) => sine(180, 0.2)(t) + sine(360, 0.1)(t) + sine(540, 0.06)(t);

test('voice focus removes loud non-voice noise but keeps voice and nearby consonants', () => {
  const hiss = noise(0.2);
  const x = make(6, (t) => {
    if (t >= 1 && t < 2) return voiceLike(t);
    if (t >= 0.9 && t < 1) return hiss(); // consonant right before the note
    if (t >= 3.5 && t < 4.5) return hiss(); // unrelated noise burst
    return 0;
  });
  const before = Float32Array.from(x);
  assert.ok(isolate(x, SR, { range: 40 }));
  assert.ok(level(x, 3.7, 4.4) < level(before, 3.7, 4.4) - 30, 'burst removed');
  assert.ok(Math.abs(level(x, 1.1, 1.9) - level(before, 1.1, 1.9)) < 0.2, 'voice kept');
  assert.ok(Math.abs(level(x, 0.92, 1) - level(before, 0.92, 1)) < 1, 'consonant kept');
});

test('voice focus leaves audio alone when there is no voice', () => {
  const x = make(2, noise(0.2));
  const before = Float32Array.from(x);
  assert.equal(isolate(x, SR, { range: 40 }), null);
  assert.deepEqual(x, before);
});

test('pop remover ducks low bursts, not the voice', () => {
  const x = make(3, (t) => (t >= 2 ? sine(60, 0.5)(t) : sine(600, 0.3)(t)));
  const before = Float32Array.from(x);
  fx.deplosive(x, SR, { frequency: 150, reduction: 12 });
  assert.ok(level(x, 2.3, 3) < level(before, 2.3, 3) - 6);
  assert.ok(Math.abs(level(x, 0.5, 1.8) - level(before, 0.5, 1.8)) < 0.3);
});

test('exciter, doubler and phone voice change the audio as described', () => {
  const bright = make(2, sine(5000, 0.3));
  const third = at(bright, 15000);
  fx.exciter(bright, SR, { frequency: 4000, mix: 30 });
  assert.ok(at(bright, 15000) - third > 30);
  const doubled = make(2, sine(440, 0.3));
  const plain = Float32Array.from(doubled);
  fx.doubler(doubled, SR, { mix: 50 });
  assert.ok(toDb(rms(doubled.map((s, i) => s - plain[i]!))) > -30);
  assert.ok(response(100, (x) => void fx.phone(x, SR)) < -30);
  assert.ok(response(8000, (x) => void fx.phone(x, SR)) < -25);
  assert.ok(Math.abs(response(1200, (x) => void fx.phone(x, SR))) < 1);
});

test('every preset renders, and Max cleanup is cleaner than automatic', () => {
  const hiss = noise(0.02);
  const x = make(8, (t) => (Math.floor(t) % 2 === 0 ? voiceLike(t) : 0) + hiss());
  const analysis = analyze(x, SR);
  const auto = autoSettings(analysis);
  const gap = (y: Float32Array) => level(y, 5.45, 5.6) - level(y, 4.2, 4.8);
  const normal = render(x, SR, analysis, auto).samples;
  for (const preset of PRESETS) {
    const out = render(x, SR, analysis, applyPreset(auto, preset));
    assert.ok(out.samples.every(Number.isFinite), preset);
    if (preset === 'Max cleanup') assert.ok(gap(out.samples) < gap(normal) - 10, `${gap(normal)} -> ${gap(out.samples)}`);
  }
  assert.equal(auto.reverb.enabled, false, 'presets do not modify the automatic settings');
});
