import type { Analysis } from '../analysis/analyze';
import { denoise } from './denoise';
import * as fx from './effects';
import { isolate } from './isolate';
import { EFFECTS, type EffectId, type Settings } from './settings';

export interface Rendered {
  samples: Float32Array;
  sampleRate: number;
  /** One entry per effect that the audio actually passed through. */
  applied: Partial<Record<EffectId, string>>;
}

/** Runs the chain on a copy of the input. */
export function render(
  input: Float32Array,
  sampleRate: number,
  analysis: Analysis,
  settings: Settings,
  onProgress: (fraction: number, step: string) => void = () => {},
): Rendered {
  const tailSeconds = Math.max(
    settings.reverb.enabled ? settings.reverb.values.decay! : 0,
    settings.delay.enabled ? Math.min(4, (settings.delay.values.time! / 1000) * 5) : 0,
  );
  let x: Float32Array = new Float32Array(input.length + Math.round(tailSeconds * sampleRate));
  x.set(input);
  const applied: Rendered['applied'] = {};

  EFFECTS.forEach(({ id, name }, index) => {
    const { enabled, values } = settings[id];
    if (!enabled) return;
    onProgress(index / EFFECTS.length, name);
    if (id === 'denoise') {
      const cleaned = analysis.noiseFloorDb === null ? null : denoise(x, analysis.noiseFloorDb, values.reduction!, values.strength);
      if (!cleaned) return; // not applied, so not reported
      x = cleaned;
      applied.denoise = `Reduced steady noise by up to ${values.reduction} dB`;
    } else {
      const report = id === 'isolate' ? isolate(x, sampleRate, values) : fx[id](x, sampleRate, values);
      if (report !== null) applied[id] = report;
    }
  });
  return { samples: x, sampleRate, applied };
}
