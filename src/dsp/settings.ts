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
  { id: 'denoise', name: 'Noise reduction', params: [p('reduction', 'Max reduction', 3, 40, 1, 'dB'), p('strength', 'Aggressiveness', 1, 3, 0.1, 'x')] },
  { id: 'hum', name: 'Hum filter', params: [p('frequency', 'Mains frequency', 50, 60, 10, 'Hz')] },
  { id: 'isolate', name: 'Voice focus', params: [p('range', 'Background cut', 6, 60, 2, 'dB')] },
  {
    id: 'gate', name: 'Gate / expander',
    params: [p('threshold', 'Threshold', -80, -20, 1, 'dB'), p('range', 'Reduction', 3, 30, 1, 'dB'), p('release', 'Release', 40, 500, 10, 'ms')],
  },
  { id: 'deplosive', name: 'Pop remover', params: [p('frequency', 'Below', 80, 250, 10, 'Hz'), p('reduction', 'Max reduction', 3, 18, 1, 'dB')] },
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
    id: 'harsh', name: 'Harshness tamer',
    params: [p('frequency', 'Frequency', 2000, 5000, 100, 'Hz'), p('threshold', 'Trigger (vs. full signal)', -18, -2, 1, 'dB'), p('reduction', 'Max reduction', 1, 9, 0.5, 'dB')],
  },
  {
    id: 'comp', name: 'Compressor',
    params: [p('threshold', 'Threshold', -60, 0, 1, 'dB'), p('ratio', 'Ratio', 1, 10, 0.5, ':1'), p('attack', 'Attack', 1, 100, 1, 'ms'), p('release', 'Release', 30, 600, 10, 'ms')],
  },
  { id: 'saturation', name: 'Saturation', params: [p('drive', 'Drive', 1, 24, 1, 'dB'), p('mix', 'Mix', 0, 100, 5, '%')] },
  { id: 'exciter', name: 'Exciter (brightness)', params: [p('frequency', 'Above', 2500, 8000, 250, 'Hz'), p('mix', 'Amount', 0, 40, 1, '%')] },
  { id: 'doubler', name: 'Doubler', params: [p('mix', 'Mix', 0, 80, 5, '%')] },
  { id: 'phone', name: 'Phone voice', params: [] },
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
  const noisy = snr !== null && snr < 60;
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
      { reduction: noisy ? Math.round(clamp((60 - snr!) * 0.7, 12, 24)) : 12, strength: 1.6 }),
    isolate: set(floor !== null, floor === null ? 'No pauses found, so there is nothing between phrases to cut.' : 'Cuts sounds between sung or spoken phrases.', { range: 30 }),
    hum: set(a.humHz !== null, a.humHz ? `Found a ${a.humHz} Hz mains tone.` : 'No mains hum detected.', { frequency: a.humHz ?? 60 }),
    gate: set(false,
      'Off because Voice focus handles the gaps.',
      { threshold: Math.round(clamp(floor === null ? -55 : floor + clamp((snr ?? 24) / 3, 4, 10), -80, -20)), range: 10, release: 180 }),
    deplosive: set(true, 'Acts only when a low-frequency burst occurs.', { frequency: 150, reduction: 9 }),
    eq: set(true, `High-pass below the voice${lowMid ? ', trimming heavy low mids' : ''}${dull ? ', adding a little presence' : ''}.`,
      { highpass, lowMidFreq: 350, lowMidGain: lowMid, lowMidQ: 1, presenceFreq: 3500, presenceGain: dull ? 2 : 0, presenceQ: 0.8, airGain: !sibilant && a.bands[6]! < 0.3 ? 1.5 : 0 }),
    deess: set(sibilant, sibilant ? `Sharp sounds dominate ${a.sibilantPercent.toFixed(0)}% of the voice.` : 'Little sibilance measured.',
      { frequency: 6500, threshold: -8, reduction: half(clamp(3 + a.sibilantPercent / 4, 3, 8)) }),
    harsh: set(a.bands[4]! > 15, a.bands[4]! > 15 ? 'Strong upper mids measured.' : 'Upper mids are not excessive.', { frequency: 3200, threshold: -7, reduction: 4 }),
    comp: set(range > 6, range > 6 ? `Level varies by ${range.toFixed(0)} dB.` : 'Level is already even.',
      { threshold: Math.round(clamp(a.voiceLevelDb, -60, 0)), ratio: range > 18 ? 4 : range > 12 ? 3 : 2, attack: 10, release: 140 }),
    saturation: set(false, 'A taste effect, so it starts off.', { drive: 6, mix: 25 }),
    exciter: set(false, 'A taste effect, so it starts off.', { frequency: 4000, mix: 10 }),
    doubler: set(false, 'A taste effect, so it starts off.', { mix: 35 }),
    phone: set(false, 'A creative effect, so it starts off.', {}),
    delay: set(false, 'A taste effect, so it starts off. Tempo is not detected.', { time: 250, feedback: 25, mix: 12 }),
    reverb: set(false, 'A taste effect, so it starts off. Room echo is not measured.', { decay: 1.2, mix: 10 }),
    output: set(true, 'Brings the result to a consistent level without clipping.', { target: -16, ceiling: -1 }),
  };
}

export const PRESETS = ['Max cleanup', 'Studio polish', 'Big space', 'Phone'] as const;
export type Preset = (typeof PRESETS)[number];

/** Starting points layered over the automatic settings. */
export function applyPreset(base: Settings, preset: Preset): Settings {
  const s = structuredClone(base);
  const on = (id: EffectId, values: Record<string, number> = {}) => {
    s[id] = { enabled: true, reason: `Set by the ${preset} preset.`, values: { ...s[id].values, ...values } };
  };
  if (preset === 'Max cleanup') {
    on('denoise', { reduction: 32, strength: 2.2 });
    on('isolate', { range: 60 });
  }
  if (preset === 'Studio polish' || preset === 'Big space') {
    on('comp', { ratio: 3 });
    on('deess');
    on('exciter', { mix: 10 });
    on('reverb', { decay: 1.2, mix: 10 });
  }
  if (preset === 'Big space') {
    on('doubler', { mix: 30 });
    on('delay', { time: 300, feedback: 30, mix: 14 });
    on('reverb', { decay: 2.4, mix: 22 });
  }
  if (preset === 'Phone') on('phone');
  return s;
}
