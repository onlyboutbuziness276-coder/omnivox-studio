import { percentile, powerSpectrum, rms, toDb } from './dsp';
import { integratedLoudness } from './loudness';
import { analyzePitch, type PitchResult } from './pitch';

export const BANDS = [
  { name: 'Rumble', from: 20, to: 80 },
  { name: 'Lows', from: 80, to: 250 },
  { name: 'Low mids', from: 250, to: 500 },
  { name: 'Mids', from: 500, to: 2000 },
  { name: 'Presence', from: 2000, to: 5000 },
  { name: 'Sibilance range', from: 5000, to: 10000 },
  { name: 'Air', from: 10000, to: 20000 },
] as const;

export interface Analysis {
  seconds: number;
  peakDb: number;
  rmsDb: number;
  loudnessLufs: number | null;
  /** Median level of the parts where the voice is active. */
  voiceLevelDb: number;
  /** Spread between quiet and loud sung or spoken parts, in dB. */
  dynamicRangeDb: number | null;
  /** null when there are no quiet gaps to measure it in. */
  noiseFloorDb: number | null;
  signalToNoiseDb: number | null;
  humHz: 50 | 60 | null;
  humChecked: boolean;
  clippedSections: number;
  /** Share of each band in the energy of the active audio, in percent. */
  bands: number[];
  /** Share of active time dominated by 5–10 kHz energy, in percent. */
  sibilantPercent: number;
  pitch: PitchResult | null;
}

export function analyze(
  x: Float32Array,
  sampleRate: number,
  onProgress: (fraction: number, step: string) => void = () => {},
): Analysis {
  if (x.length < sampleRate) throw new Error('Record or upload at least 1 second of audio.');

  onProgress(0, 'Measuring levels');
  let peak = 0;
  for (const s of x) peak = Math.max(peak, Math.abs(s));
  if (peak < 0.001) throw new Error('This audio is silent or almost silent, so there is nothing to analyze.');

  // Flat runs at the maximum level indicate clipping.
  let clippedSections = 0;
  let run = 0;
  for (const s of x) {
    const flat = peak > 0.5 && Math.abs(s) >= Math.min(0.999, peak - 0.00002);
    run = flat ? run + 1 : 0;
    if (run === 3) clippedSections++;
  }

  const frame = Math.round(sampleRate * 0.05);
  const levels: number[] = [];
  for (let start = 0; start + frame <= x.length; start += frame) levels.push(toDb(rms(x, start, start + frame)));

  const quiet = percentile(levels, 10);
  const loud = percentile(levels, 95);
  const hasGaps = loud - quiet >= 15;
  const noiseFloorDb = hasGaps ? quiet : null;
  const activeAbove = hasGaps ? Math.max(quiet + 10, loud - 35) : loud - 35;
  const active = levels.filter((l) => l > activeAbove);
  const signalToNoiseDb = noiseFloorDb === null ? null : percentile(active, 50) - noiseFloorDb;
  const dynamicRangeDb = active.length >= 10 ? percentile(active, 95) - percentile(active, 10) : null;

  onProgress(0.15, 'Measuring loudness');
  const loudnessLufs = integratedLoudness(x, sampleRate);

  onProgress(0.25, 'Reading the frequency balance');
  const size = 4096;
  const totals: number[] = BANDS.map(() => 0);
  let activeBlocks = 0;
  let sibilantBlocks = 0;
  for (let start = 0; start + size <= x.length; start += size / 2) {
    if (toDb(rms(x, start, start + size)) <= activeAbove) continue;
    const power = powerSpectrum(x, start, size);
    const block: number[] = BANDS.map(() => 0);
    BANDS.forEach((band, b) => {
      const first = Math.ceil((band.from * size) / sampleRate);
      const last = Math.min(size / 2, Math.ceil((band.to * size) / sampleRate));
      for (let k = first; k < last; k++) block[b]! += power[k]!;
      totals[b]! += block[b]!;
    });
    const sum = block.reduce((a, b) => a + b, 0);
    activeBlocks++;
    if (sum > 0 && block[5]! / sum > 0.5) sibilantBlocks++;
  }
  const total = totals.reduce((a, b) => a + b, 0);
  const bands = totals.map((v) => (total > 0 ? (100 * v) / total : 0));

  onProgress(0.45, 'Checking for electrical hum');
  const { humHz, humChecked } = findHum(x, sampleRate, noiseFloorDb);

  onProgress(0.55, 'Tracking pitch');
  const gate = Math.pow(10, activeAbove / 20);
  const pitch = analyzePitch(x, sampleRate, gate, (f) => onProgress(0.55 + 0.45 * f, 'Tracking pitch'));

  return {
    seconds: x.length / sampleRate,
    peakDb: toDb(peak),
    rmsDb: toDb(rms(x)),
    loudnessLufs,
    voiceLevelDb: percentile(active, 50),
    dynamicRangeDb,
    noiseFloorDb,
    signalToNoiseDb,
    humHz,
    humChecked,
    clippedSections,
    bands,
    sibilantPercent: activeBlocks ? (100 * sibilantBlocks) / activeBlocks : 0,
    pitch,
  };
}

/** Looks for steady mains tones in quiet stretches only, so singing isn't mistaken for hum. */
function findHum(x: Float32Array, sampleRate: number, noiseFloorDb: number | null) {
  const none = { humHz: null, humChecked: false };
  if (noiseFloorDb === null) return none;
  const size = sampleRate > 50000 ? 32768 : 16384;
  const sum = new Float64Array(size / 2);
  let blocks = 0;
  for (let start = 0; start + size <= x.length && blocks < 40; start += size / 4) {
    let isQuiet = true;
    const step = Math.floor(size / 8);
    for (let i = 0; i < 8 && isQuiet; i++) {
      isQuiet = toDb(rms(x, start + i * step, start + (i + 1) * step)) < noiseFloorDb + 6;
    }
    if (!isQuiet) continue;
    powerSpectrum(x, start, size).forEach((p, k) => (sum[k]! += p));
    blocks++;
  }
  if (blocks === 0) return none;

  const binHz = sampleRate / size;
  const prominence = (hz: number) => {
    const centre = Math.round(hz / binHz);
    let top = 0;
    for (let k = centre - 1; k <= centre + 1; k++) top = Math.max(top, sum[k]!);
    const around: number[] = [];
    for (let k = centre - 12; k <= centre + 12; k++) {
      if (k > 0 && Math.abs(k - centre) > 3) around.push(sum[k]!);
    }
    return 10 * Math.log10(top / Math.max(1e-20, percentile(around, 50)));
  };
  const score = (base: number) => Math.max(prominence(base), prominence(base * 2), prominence(base * 3));
  const fifty = score(50);
  const sixty = score(60);
  const humHz: 50 | 60 | null = Math.max(fifty, sixty) < 15 ? null : sixty >= fifty ? 60 : 50;
  return { humHz, humChecked: true };
}
