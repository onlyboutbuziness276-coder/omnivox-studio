import type { Recording } from './recorder';

const MAX_BYTES = 150 * 1024 * 1024;
export const MAX_SECONDS = 600;

/** Decodes an audio file to a mono 48 kHz working copy. The file itself is not changed. */
export async function importFile(file: File): Promise<Recording> {
  if (file.size > MAX_BYTES) throw new Error('That file is over 150 MB. Please choose a shorter one.');
  const decoder = new OfflineAudioContext(1, 1, 48000);
  let buffer: AudioBuffer;
  try {
    buffer = await decoder.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('This browser could not read that file. Try WAV, M4A or MP3.');
  }
  if (buffer.duration > MAX_SECONDS) throw new Error('Files are limited to 10 minutes for now.');
  const samples = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    for (let i = 0; i < samples.length; i++) samples[i]! += channel[i]! / buffer.numberOfChannels;
  }
  return { samples, sampleRate: buffer.sampleRate };
}
