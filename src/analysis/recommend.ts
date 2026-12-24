import type { Analysis } from './analyze';

export interface Advice {
  title: string;
  reason: string;
}

/** Fixed, transparent rules applied to the measurements. No machine learning. */
export function recommend(a: Analysis): Advice[] {
  const advice: Advice[] = [];
  const add = (title: string, reason: string) => advice.push({ title, reason });

  if (a.clippedSections > 0) {
    add('Re-record if you can', `Found ${a.clippedSections} clipped section(s). Effects cannot restore clipped audio well; lower the input or move back from the mic.`);
  }
  if (a.signalToNoiseDb !== null && a.signalToNoiseDb < 30) {
    add('Noise reduction', `The vocal is only ${a.signalToNoiseDb.toFixed(0)} dB above the background.`);
  } else if (a.signalToNoiseDb !== null && a.signalToNoiseDb < 45) {
    add('Gentle expander', `Some background is audible in gaps (${a.signalToNoiseDb.toFixed(0)} dB below the vocal).`);
  }
  if (a.humHz) add(`${a.humHz} Hz hum filter`, 'A steady mains-frequency tone was found in the quiet parts.');
  if (a.bands[0]! > 3) add('High-pass filter around 80 Hz', `${a.bands[0]!.toFixed(0)}% of the energy is below 80 Hz, usually rumble or handling noise.`);
  if (a.dynamicRangeDb !== null && a.dynamicRangeDb > 14) {
    add('Compression', `Levels vary by about ${a.dynamicRangeDb.toFixed(0)} dB between quieter and louder parts.`);
  }
  if (a.sibilantPercent > 8) add('De-esser', `Sharp 5–10 kHz sounds dominate ${a.sibilantPercent.toFixed(0)}% of the active audio.`);
  if (a.bands[2]! > 45) add('Try a small cut at 250–500 Hz', 'A large share of energy is in the low mids, which can sound boxy. Trust your ears.');
  if (a.loudnessLufs !== null && a.loudnessLufs < -24) {
    add('Raise the level', `Loudness is ${a.loudnessLufs.toFixed(1)} LUFS, which is quiet. Add gain after cleanup.`);
  }
  return advice;
}
