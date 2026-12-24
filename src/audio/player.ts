import { setAudioSession } from './audioSession';
import type { Recording } from './recorder';

/**
 * Starts playback and returns a stop function. Call directly from a tap;
 * `load` may be asynchronous. The recording is copied, never modified.
 */
export function play(load: () => Promise<Recording>, onEnded: () => void, onError: (e: unknown) => void) {
  setAudioSession('playback');
  const context = new AudioContext();
  void context.resume();
  let closed = false;

  const stop = () => {
    if (closed) return;
    closed = true;
    void context.close();
  };

  load()
    .then(({ samples, sampleRate }) => {
      if (closed) return;
      const buffer = context.createBuffer(1, samples.length, sampleRate);
      buffer.getChannelData(0).set(samples);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.onended = () => {
        stop();
        onEnded();
      };
      source.start();
    })
    .catch((error) => {
      stop();
      onError(error);
    });

  return stop;
}
