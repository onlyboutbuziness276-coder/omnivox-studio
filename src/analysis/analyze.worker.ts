import { analyze } from './analyze';

self.onmessage = ({ data }: MessageEvent<{ samples: Float32Array; sampleRate: number }>) => {
  try {
    const result = analyze(data.samples, data.sampleRate, (fraction, step) =>
      self.postMessage({ type: 'progress', fraction, step }),
    );
    self.postMessage({ type: 'result', result });
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Analysis failed.' });
  }
};
