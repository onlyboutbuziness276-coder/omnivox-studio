import { useCallback, useEffect, useRef, useState } from 'react';
import type { Analysis } from '../analysis/analyze';
import { integratedLoudness } from '../analysis/loudness';
import { playBoth, type Version } from '../audio/abPlayer';
import type { Recording } from '../audio/recorder';
import { encodeWav } from '../audio/wav';
import type { Rendered } from '../dsp/render';
import { runMix } from '../dsp/runMix';
import { applyPreset, autoSettings, EFFECTS, PRESETS, type EffectId, type Settings } from '../dsp/settings';
import { loadAudio, saveTake, type TakeInfo } from '../storage/takeStore';
import { Measurements } from './Measurements';

interface Props {
  take: TakeInfo;
  /** True while something else is using audio. */
  blocked: boolean;
  onBeforePlay(): void;
  onSaved(): void;
  onClose(): void;
}

interface Mix {
  analysis: Analysis;
  original: Recording;
  rendered: Rendered;
  /** Playback gain that makes the processed version as loud as the original. */
  matchGain: number;
}

const describe = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

export function AutoMixPanel({ take, blocked, onBeforePlay, onSaved, onClose }: Props) {
  const [mix, setMix] = useState<Mix | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [progress, setProgress] = useState<{ fraction: number; step: string } | null>(null);
  const [stale, setStale] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [version, setVersion] = useState<Version>('processed');
  const [matched, setMatched] = useState(true);
  const [playing, setPlaying] = useState(false);
  const player = useRef<ReturnType<typeof playBoth> | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const job = useRef(0);

  const stop = useCallback(() => {
    player.current?.stop();
    player.current = null;
    setPlaying(false);
  }, []);

  const process = useCallback(
    async (previous?: { analysis: Analysis; settings: Settings }) => {
      const id = ++job.current;
      cancel.current?.();
      stop();
      setError('');
      setMessage('');
      setProgress({ fraction: 0, step: 'Loading audio' });
      const fail = (text: string) => {
        setError(text);
        setProgress(null);
      };
      try {
        const [working, original] = await Promise.all([loadAudio(take.id), loadAudio(take.id)]);
        if (id !== job.current) return;
        cancel.current = runMix(
          { ...working, ...previous },
          {
            onProgress: (fraction, step) => setProgress({ fraction, step }),
            onError: fail,
            onResult: ({ analysis, settings, rendered }) => {
              const before = analysis.loudnessLufs;
              const after = integratedLoudness(rendered.samples, rendered.sampleRate);
              const matchGain = before === null || after === null ? 1 : Math.min(1, Math.pow(10, (before - after) / 20));
              setMix({ analysis, original, rendered, matchGain });
              setSettings(settings);
              setStale(false);
              setProgress(null);
            },
          },
        );
      } catch (e) {
        fail(describe(e));
      }
    },
    [take.id, stop],
  );

  useEffect(() => {
    void process();
    return () => {
      job.current++;
      cancel.current?.();
      player.current?.stop();
    };
  }, [process]);

  useEffect(() => {
    if (blocked) stop();
  }, [blocked, stop]);

  const gainFor = (match: boolean) => (match && mix ? mix.matchGain : 1);

  const listen = (next: Version) => {
    setVersion(next);
    if (player.current) player.current.select(next, gainFor(matched));
  };

  const togglePlay = () => {
    if (playing) return stop();
    if (!mix) return;
    onBeforePlay();
    try {
      player.current = playBoth(
        { original: mix.original, processed: mix.rendered },
        version,
        gainFor(matched),
        () => setPlaying(false),
      );
      setPlaying(true);
    } catch (e) {
      setError(describe(e));
    }
  };

  const change = (id: EffectId, patch: { enabled?: boolean; key?: string; value?: number }) => {
    if (!settings) return;
    const current = settings[id];
    setSettings({
      ...settings,
      [id]: {
        ...current,
        enabled: patch.enabled ?? current.enabled,
        values: patch.key ? { ...current.values, [patch.key]: patch.value! } : current.values,
      },
    });
    setStale(true);
    setMessage('');
  };

  const name = `${take.name.replace(/\.(wav|m4a|mp3|aac|caf)$/i, '')} mixed`;

  const save = async () => {
    if (!mix) return;
    const createdAt = Date.now();
    const { samples, sampleRate } = mix.rendered;
    try {
      await saveTake(
        { id: `${createdAt}-mix`, name, createdAt, seconds: samples.length / sampleRate },
        { samples, sampleRate },
      );
      setMessage('Saved as a new take. The original is unchanged.');
      onSaved();
    } catch (e) {
      setError(`Could not save. ${describe(e)}`);
    }
  };

  const exportWav = async () => {
    if (!mix) return;
    const filename = `${name.replace(/[^\p{L}\p{N} ._-]+/gu, '-')}.wav`;
    const file = new File([encodeWav(mix.rendered.samples, mix.rendered.sampleRate)], filename, { type: 'audio/wav' });
    try {
      // The iPhone share sheet offers "Save to Files".
      if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };

  const busy = progress !== null;

  return (
    <section className="panel" aria-live="polite">
      <h2>OmniAutoMix</h2>
      <p>{take.name}</p>
      {error && <p role="alert" className="missing">{error}</p>}
      {progress && (
        <>
          <progress max={1} value={progress.fraction} />
          <p>{progress.step}…</p>
        </>
      )}

      {mix && settings && (
        <>
          <div className="ab" role="group" aria-label="Compare">
            {(['original', 'processed'] as const).map((v) => (
              <button key={v} aria-pressed={version === v} onClick={() => listen(v)}>
                {v === 'original' ? 'Original' : 'Processed'}
              </button>
            ))}
          </div>
          <button className="record" disabled={busy || blocked} onClick={togglePlay}>
            {playing ? 'Stop' : `Play ${version}`}
          </button>
          <label className="check">
            <input
              type="checkbox"
              checked={matched}
              onChange={(e) => {
                setMatched(e.target.checked);
                player.current?.select(version, gainFor(e.target.checked));
              }}
            />
            Match loudness for a fair comparison
          </label>

          {stale && <p className="ok">Settings changed. Tap Reprocess to hear them.</p>}
          <div className="actions">
            <button disabled={busy} onClick={() => void process({ analysis: mix.analysis, settings })}>Reprocess</button>
            <button disabled={busy} onClick={() => void process()}>Reset to auto</button>
            <button disabled={busy || stale} onClick={() => void save()}>Save new version</button>
            <button disabled={busy || stale} onClick={() => void exportWav()}>Export WAV</button>
          </div>
          {message && <p className="ok">{message}</p>}

          <h2>Presets</h2>
          <div className="actions">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                disabled={busy}
                onClick={() => {
                  const next = applyPreset(autoSettings(mix.analysis), preset);
                  setSettings(next);
                  setStale(true);
                  void process({ analysis: mix.analysis, settings: next });
                }}
              >
                {preset}
              </button>
            ))}
          </div>

          <h2>Effects</h2>
          {EFFECTS.map((effect) => {
            const setting = settings[effect.id];
            const unavailable = effect.id === 'denoise' && mix.analysis.noiseFloorDb === null;
            return (
              <div className="effect" key={effect.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={setting.enabled && !unavailable}
                    disabled={busy || unavailable}
                    onChange={(e) => change(effect.id, { enabled: e.target.checked })}
                  />
                  <strong>{effect.name}</strong>
                </label>
                <small>{setting.reason}</small>
                <small className={mix.rendered.applied[effect.id] ? 'ok' : undefined}>
                  {mix.rendered.applied[effect.id] ? `In this render: ${mix.rendered.applied[effect.id]}` : 'Not in this render'}
                </small>
                <details>
                  <summary>Controls</summary>
                  {effect.params.map((param) => (
                    <label className="slider" key={param.key}>
                      <span>{param.label}: {setting.values[param.key]} {param.unit}</span>
                      <input
                        type="range"
                        min={param.min}
                        max={param.max}
                        step={param.step}
                        value={setting.values[param.key]}
                        disabled={busy || unavailable}
                        onChange={(e) => change(effect.id, { key: param.key, value: Number(e.target.value) })}
                      />
                    </label>
                  ))}
                </details>
              </div>
            );
          })}

          <details>
            <summary>Measurements of the original</summary>
            <Measurements result={mix.analysis} />
          </details>
          <p>Signal processing with rule-based settings, not a trained AI model.</p>
        </>
      )}
      <button onClick={onClose}>Close</button>
    </section>
  );
}
