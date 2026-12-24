import { analyze, type Analysis } from '../analysis/analyze';
import { render } from './render';
import { autoSettings, type Settings } from './settings';

export interface MixRequest {
  samples: Float32Array;
  sampleRate: number;
  /** Omit both to analyze and choose settings automatically. */
  analysis?: Analysis;
  settings?: Settings;
}

self.onmessage = ({ data }: MessageEvent<MixRequest>) => {
  const progress = (fraction: number, step: string) => self.postMessage({ type: 'progress', fraction, step });
  try {
    const analysis = data.analysis ?? analyze(data.samples, data.sampleRate, (f, step) => progress(f * 0.5, step));
    const settings = data.settings ?? autoSettings(analysis);
    const rendered = render(data.samples, data.sampleRate, analysis, settings, (f, step) => progress(0.5 + f * 0.5, step));
    self.postMessage({ type: 'result', analysis, settings, rendered });
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Processing failed. The file may be too large for this device.' });
  }
};
