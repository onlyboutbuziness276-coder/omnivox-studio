import { setAudioSession } from './audioSession';
import type { Recording } from './recorder';

export type Version = 'original' | 'processed';

/** Plays both versions in sync so you can switch between them instantly. Call from a tap. */
export function playBoth(
  versions: Record<Version, Recording>,
  start: Version,
  processedGain: number,
  onEnded: () => void,
) {
  setAudioSession('playback');
  const context = new AudioContext();
  void context.resume();
  const gains = {} as Record<Version, GainNode>;
  let longest: AudioBufferSourceNode | undefined;
  let longestLength = 0;
  const at = context.currentTime + 0.05;
  for (const name of ['original', 'processed'] as const) {
    const { samples, sampleRate } = versions[name];
    const buffer = context.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);
    const source = context.createBufferSource();
    source.buffer = buffer;
    gains[name] = context.createGain();
    source.connect(gains[name]).connect(context.destination);
    source.start(at);
    if (buffer.duration > longestLength) {
      longest = source;
      longestLength = buffer.duration;
    }
  }
  let closed = false;
  const stop = () => {
    if (closed) return;
    closed = true;
    void context.close();
  };
  longest!.onended = () => {
    stop();
    onEnded();
  };
  const select = (version: Version, gain: number) => {
    gains.original.gain.value = version === 'original' ? 1 : 0;
    gains.processed.gain.value = version === 'processed' ? gain : 0;
  };
  select(start, processedGain);
  return { stop, select };
}
