import type { Analysis } from '../analysis/analyze';

export interface Param {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

const p = (key: string, label: string, min: number, max: number, step: number, unit: string): Param => ({
  key, label, min, max, step, unit,
});

/** Listed in processing order. */
export const EFFECTS = [
  { id: 'denoise', name: 'Noise reduction', params: [p('reduction', 'Max reduction', 3, 24, 1, 'dB')] },
  { id: 'hum', name: 'Hum filter', params: [p('frequency', 'Mains frequency', 50, 60, 10, 'Hz')] },
  {
    id: 'gate', name: 'Gate / expander',
    params: [p('threshold', 'Threshold', -80, -20, 1, 'dB'), p('range', 'Reduction', 3, 30, 1, 'dB'), p('release', 'Release', 40, 500, 10, 'ms')],
  },
  {
    id: 'eq', name: 'Parametric EQ',
    params: [
      p('highpass', 'High-pass', 20, 180, 5, 'Hz'),
      p('lowMidFreq', 'Low-mid frequency', 150, 800, 10, 'Hz'),
      p('lowMidGain', 'Low-mid gain', -9, 9, 0.5, 'dB'),
      p('lowMidQ', 'Low-mid Q', 0.3, 4, 0.1, ''),
      p('presenceFreq', 'Presence frequency', 1500, 6000, 100, 'Hz'),
      p('presenceGain', 'Presence gain', -9, 9, 0.5, 'dB'),
      p('presenceQ', 'Presence Q', 0.3, 4, 0.1, ''),
      p('airGain', 'Air shelf (10 kHz)', -9, 9, 0.5, 'dB'),
    ],
  },
  {
    id: 'deess', name: 'De-esser',
    params: [p('frequency', 'Frequency', 4000, 10000, 100, 'Hz'), p('threshold', 'Trigger (vs. full signal)', -18, -2, 1, 'dB'), p('reduction', 'Max reduction', 1, 12, 0.5, 'dB')],
  },
  {
    id: 'comp', name: 'Compressor',
    params: [p('threshold', 'Threshold', -60, 0, 1, 'dB'), p('ratio', 'Ratio', 1, 10, 0.5, ':1'), p('attack', 'Attack', 1, 100, 1, 'ms'), p('release', 'Release', 30, 600, 10, 'ms')],
  },
  { id: 'saturation', name: 'Saturation', params: [p('drive', 'Drive', 1, 24, 1, 'dB'), p('mix', 'Mix', 0, 100, 5, '%')] },
  { id: 'delay', name: 'Delay', params: [p('time', 'Time', 40, 900, 10, 'ms'), p('feedback', 'Feedback', 0, 75, 5, '%'), p('mix', 'Mix', 0, 60, 1, '%')] },
  { id: 'reverb', name: 'Reverb', params: [p('decay', 'Decay', 0.3, 4, 0.1, 's'), p('mix', 'Mix', 0, 60, 1, '%')] },
  { id: 'output', name: 'Output level and limiter', params: [p('target', 'Target loudness', -24, -9, 1, 'LUFS'), p('ceiling', 'Peak ceiling', -6, -0.5, 0.5, 'dB')] },
] as const;

export type EffectId = (typeof EFFECTS)[number]['id'];

export interface EffectSetting {
  enabled: boolean;
  values: Record<string, number>;
  /** Why automatic processing chose this. */
  reason: string;
}

export type Settings = Record<EffectId, EffectSetting>;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const half = (v: number) => Math.round(v * 2) / 2;

/** Conservative, rule-based settings calculated from the measurements. */
export function autoSettings(a: Analysis): Settings {
  const set = (enabled: boolean, reason: string, values: Record<string, number>): EffectSetting => ({ enabled, reason, values });
  const snr = a.signalToNoiseDb;
  const floor = a.noiseFloorDb;
  const noisy = snr !== null && snr < 50;
  const range = a.dynamicRangeDb ?? 0;
  const lowNote = a.pitch?.lowHz;
  const highpass = lowNote ? clamp(Math.round((lowNote * 0.7) / 5) * 5, 50, 100) : 70;
  const lowMid = a.bands[2]! > 30 ? -half(clamp((a.bands[2]! - 30) / 6, 1, 4)) : 0;
  const sibilant = a.sibilantPercent > 3;
  const dull = !sibilant && a.bands[4]! < 3;

  return {
    denoise: set(noisy, floor === null
      ? 'Unavailable: there is no quiet gap to learn the noise from.'
      : noisy ? `Voice is ${snr!.toFixed(0)} dB above the background.` : 'Background is already low.',
      { reduction: noisy ? Math.round(clamp((50 - snr!) * 0.6, 6, 18)) : 8 }),
    hum: set(a.humHz !== null, a.humHz ? `Found a ${a.humHz} Hz mains tone.` : 'No mains hum detected.', { frequency: a.humHz ?? 60 }),
    gate: set(snr !== null && snr < 55,
      floor === null ? 'No quiet gaps to set a threshold from.' : `Noise floor measured at ${floor.toFixed(0)} dB.`,
      { threshold: Math.round(clamp(floor === null ? -55 : floor + clamp((snr ?? 24) / 3, 4, 10), -80, -20)), range: 10, release: 180 }),
    eq: set(true, `High-pass below the voice${lowMid ? ', trimming heavy low mids' : ''}${dull ? ', adding a little presence' : ''}.`,
      { highpass, lowMidFreq: 350, lowMidGain: lowMid, lowMidQ: 1, presenceFreq: 3500, presenceGain: dull ? 2 : 0, presenceQ: 0.8, airGain: !sibilant && a.bands[6]! < 0.3 ? 1.5 : 0 }),
    deess: set(sibilant, sibilant ? `Sharp sounds dominate ${a.sibilantPercent.toFixed(0)}% of the voice.` : 'Little sibilance measured.',
      { frequency: 6500, threshold: -8, reduction: half(clamp(3 + a.sibilantPercent / 4, 3, 8)) }),
    comp: set(range > 6, range > 6 ? `Level varies by ${range.toFixed(0)} dB.` : 'Level is already even.',
      { threshold: Math.round(clamp(a.voiceLevelDb, -60, 0)), ratio: range > 18 ? 4 : range > 12 ? 3 : 2, attack: 10, release: 140 }),
    saturation: set(false, 'A taste effect, so it starts off.', { drive: 6, mix: 25 }),
    delay: set(false, 'A taste effect, so it starts off. Tempo is not detected.', { time: 250, feedback: 25, mix: 12 }),
    reverb: set(false, 'A taste effect, so it starts off. Room echo is not measured.', { decay: 1.2, mix: 10 }),
    output: set(true, 'Brings the result to a consistent level without clipping.', { target: -16, ceiling: -1 }),
  };
}
