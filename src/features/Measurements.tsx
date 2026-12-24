import { BANDS, type Analysis } from '../analysis/analyze';

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

function note(hz: number) {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${NOTES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

const value = (v: number | null, unit: string) => (v === null ? 'Not measurable' : `${v.toFixed(1)} ${unit}`);

export function Measurements({ result }: { result: Analysis }) {
  const rows: [string, string][] = [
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
      ];


  return (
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
    </>
  );
}
