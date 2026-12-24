import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/analysis/analyze';
import { integratedLoudness } from '../src/analysis/loudness';

const SR = 48000;
const make = (seconds: number, f: (t: number) => number) =>
  Float32Array.from({ length: seconds * SR }, (_, i) => f(i / SR));
const sine = (hz: number, amp: number) => (t: number) => amp * Math.sin(2 * Math.PI * hz * t);
/** Repeatable white noise. */
function noise(amp: number) {
  let seed = 1;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return amp * ((seed / 2147483647) * 2 - 1);
  };
}
/** One second on, one second off. */
const gated = (f: (t: number) => number) => (t: number) => (Math.floor(t) % 2 === 0 ? f(t) : 0);

test('loudness matches the BS.1770 reference tone', () => {
  assert.ok(Math.abs(integratedLoudness(make(3, sine(997, 1)), SR)! + 3.01) < 0.1);
});

test('levels, pitch and stability of a steady tone', () => {
  const a = analyze(make(3, sine(220, 0.5)), SR);
  assert.ok(Math.abs(a.peakDb + 6.02) < 0.1);
  assert.ok(Math.abs(a.rmsDb + 9.03) < 0.1);
  assert.ok(Math.abs(a.pitch!.medianHz - 220) < 1);
  assert.ok(a.pitch!.stabilityCents! < 5);
  assert.equal(a.clippedSections, 0);
  assert.equal(a.noiseFloorDb, null, 'no gaps, so no noise figure');
  assert.ok(a.bands[1]! > 95, '220 Hz belongs in the lows');
});

test('noise floor comes from the gaps', () => {
  const hiss = noise(0.01);
  const tone = gated(sine(220, 0.4));
  const a = analyze(make(6, (t) => tone(t) + hiss()), SR);
  assert.ok(Math.abs(a.noiseFloorDb! + 44.8) < 1.5, String(a.noiseFloorDb));
  assert.ok(Math.abs(a.signalToNoiseDb! - 33.8) < 2, String(a.signalToNoiseDb));
  assert.equal(a.humHz, null);
  assert.equal(a.humChecked, true);
});

test('finds 50 Hz and 60 Hz hum', () => {
  for (const hz of [50, 60] as const) {
    const hiss = noise(0.001);
    const hum = sine(hz, 0.01);
    const tone = gated(sine(330, 0.4));
    assert.equal(analyze(make(8, (t) => tone(t) + hum(t) + hiss()), SR).humHz, hz);
  }
});

test('detects clipping', () => {
  const a = analyze(make(2, (t) => Math.max(-1, Math.min(1, sine(200, 1.5)(t)))), SR);
  assert.ok(a.clippedSections > 100);
});

test('flags high-frequency bursts as sibilant', () => {
  const tone = sine(220, 0.3);
  const burst = sine(7000, 0.3);
  const a = analyze(make(4, (t) => (t % 1 < 0.75 ? tone(t) : burst(t))), SR);
  assert.ok(a.sibilantPercent > 15 && a.sibilantPercent < 35, String(a.sibilantPercent));
});

test('noise alone has no pitch', () => {
  assert.equal(analyze(make(3, noise(0.2)), SR).pitch, null);
});

test('rejects silence and very short audio', () => {
  assert.throws(() => analyze(new Float32Array(SR * 2), SR), /silent/);
  assert.throws(() => analyze(new Float32Array(100), SR), /1 second/);
});
