import type { Analysis } from '../analysis/analyze';
import type { MixRequest } from './mix.worker';
import type { Rendered } from './render';
import type { Settings } from './settings';

export interface MixResult {
  analysis: Analysis;
  settings: Settings;
  rendered: Rendered;
}

/** Analyzes and renders off the main thread. Returns a cancel function. */
export function runMix(
  request: MixRequest,
  handlers: {
    onProgress(fraction: number, step: string): void;
    onResult(result: MixResult): void;
    onError(message: string): void;
  },
): () => void {
  const worker = new Worker(new URL('./mix.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') return handlers.onProgress(data.fraction, data.step);
    worker.terminate();
    if (data.type === 'result') handlers.onResult(data);
    else handlers.onError(data.message);
  };
  worker.onerror = () => {
    worker.terminate();
    handlers.onError('Processing stopped. The file may be too large for this device, or the browser is out of date.');
  };
  // Transfers a loaded copy; the stored original is untouched.
  worker.postMessage(request, [request.samples.buffer]);
  return () => worker.terminate();
}
