import { useEffect, useState } from 'react';
import { BANDS, type Analysis } from '../analysis/analyze';
import { recommend } from '../analysis/recommend';
import { runAnalysis } from '../analysis/runAnalysis';
import { loadAudio, type TakeInfo } from '../storage/takeStore';

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

function note(hz: number) {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${NOTES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

const value = (v: number | null, unit: string) => (v === null ? 'Not measurable' : `${v.toFixed(1)} ${unit}`);

export function AnalysisPanel({ take, onClose }: { take: TakeInfo; onClose(): void }) {
  const [progress, setProgress] = useState({ fraction: 0, step: 'Loading audio' });
  const [result, setResult] = useState<Analysis | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancel: (() => void) | undefined;
    let closed = false;
    setResult(null);
    setError('');
    setProgress({ fraction: 0, step: 'Loading audio' });
    loadAudio(take.id)
      .then((recording) => {
        if (closed) return;
        cancel = runAnalysis(recording, {
          onProgress: (fraction, step) => setProgress({ fraction, step }),
          onResult: setResult,
          onError: setError,
        });
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the audio.'));
    return () => {
      closed = true;
      cancel?.();
    };
  }, [take.id]);

  const rows: [string, string][] = result
    ? [
        ['Peak level', value(result.peakDb, 'dBFS')],
        ['Average level (RMS)', value(result.rmsDb, 'dBFS')],
        ['Loudness', value(result.loudnessLufs, 'LUFS')],
        ['Dynamic range', value(result.dynamicRangeDb, 'dB')],
        ['Background noise', value(result.noiseFloorDb, 'dBFS')],
        ['Vocal above noise', value(result.signalToNoiseDb, 'dB')],
        ['Mains hum', result.humHz ? `${result.humHz} Hz` : result.humChecked ? 'None found' : 'Not measurable'],
        ['Clipped sections', String(result.clippedSections)],
        ['Sibilant time (estimate)', `${result.sibilantPercent.toFixed(0)}%`],
        ['Pitch range', result.pitch ? `${note(result.pitch.lowHz)} to ${note(result.pitch.highHz)}` : 'No clear pitch'],
        ['Held-note wobble', result.pitch?.stabilityCents != null ? `±${result.pitch.stabilityCents.toFixed(0)} cents` : 'Not measurable'],
      ]
    : [];

  const advice = result ? recommend(result) : [];

  return (
    <section className="panel" aria-live="polite">
      <h2>OmniAnalyze</h2>
      <p>{take.name}</p>
      {error && <p role="alert" className="missing">{error}</p>}
      {!result && !error && (
        <>
          <progress max={1} value={progress.fraction} />
          <p>{progress.step}…</p>
        </>
      )}
      {result && (
        <>
          <ul>
            {rows.map(([label, v]) => (
              <li key={label}>
                <span>{label}</span>
                <strong>{v}</strong>
              </li>
            ))}
          </ul>
          <h2>Tonal balance</h2>
          {BANDS.map((band, i) => (
            <div className="band" key={band.name}>
              <span>{band.name}</span>
              <div className="meter"><div style={{ width: `${result.bands[i]}%` }} /></div>
              <span>{result.bands[i]!.toFixed(0)}%</span>
            </div>
          ))}
          <h2>Suggestions</h2>
          {advice.length === 0 ? (
            <p>Nothing in these measurements calls for a fix.</p>
          ) : (
            advice.map((a) => (
              <p key={a.title}><strong>{a.title}.</strong> {a.reason}</p>
            ))
          )}
          <p>
            Signal measurements and fixed rules, not AI. Distortion other than clipping, room echo and vocal
            character are not measured. Results assume a solo vocal; a beat in the audio will skew them.
          </p>
        </>
      )}
      <button onClick={onClose}>Close</button>
    </section>
  );
}
