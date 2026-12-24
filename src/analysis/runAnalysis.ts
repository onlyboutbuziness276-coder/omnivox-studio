import type { Recording } from '../audio/recorder';
import type { Analysis } from './analyze';

/** Runs the analysis off the main thread. Returns a cancel function. */
export function runAnalysis(
  recording: Recording,
  handlers: {
    onProgress(fraction: number, step: string): void;
    onResult(result: Analysis): void;
    onError(message: string): void;
  },
): () => void {
  const worker = new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') return handlers.onProgress(data.fraction, data.step);
    worker.terminate();
    if (data.type === 'result') handlers.onResult(data.result);
    else handlers.onError(data.message);
  };
  worker.onerror = () => {
    worker.terminate();
    handlers.onError('The analyzer could not run in this browser. Try updating it.');
  };
  // Transfers the loaded copy; the stored original is untouched.
  worker.postMessage(recording, [recording.samples.buffer]);
  return () => worker.terminate();
}
