import { useCallback, useEffect, useRef, useState } from 'react';
import { importFile, MAX_SECONDS } from '../audio/importFile';
import { play } from '../audio/player';
import { Recorder, type Recording } from '../audio/recorder';
import { deleteTake, listTakes, loadAudio, saveTake, type TakeInfo } from '../storage/takeStore';
import { AutoMixPanel } from './AutoMixPanel';

type Status = 'idle' | 'starting' | 'recording' | 'saving';

function formatTime(seconds: number) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function describe(error: unknown) {
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return 'Microphone access was blocked. Allow the microphone for this site in your browser settings, then reload.';
  }
  if (error instanceof DOMException && error.name === 'NotFoundError') return 'No microphone was found.';
  return error instanceof Error ? error.message : 'Something went wrong.';
}

export function RecorderPanel() {
  const [status, setStatus] = useState<Status>('idle');
  const [takes, setTakes] = useState<TakeInfo[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [message, setMessage] = useState('');
  // A take that could not be written to storage stays here until saved or discarded.
  const [unsaved, setUnsaved] = useState<{ info: TakeInfo; recording: Recording } | null>(null);
  const [analyzing, setAnalyzing] = useState<TakeInfo | null>(null);
  const recorder = useRef<Recorder | null>(null);
  const stopPlayback = useRef<(() => void) | null>(null);

  const refresh = useCallback(async () => setTakes(await listTakes()), []);

  useEffect(() => {
    refresh().catch((e) => setMessage(describe(e)));
  }, [refresh]);

  const stopPlaying = useCallback(() => {
    stopPlayback.current?.();
    stopPlayback.current = null;
    setPlayingId(null);
  }, []);

  const store = useCallback(
    async (info: TakeInfo, recording: Recording) => {
      try {
        await saveTake(info, recording);
      } catch (e) {
        setUnsaved({ info, recording });
        setMessage(`This take is not saved yet. Keep this page open. ${describe(e)}`);
        return;
      }
      setUnsaved(null);
      setMessage('');
      await refresh().catch((e) => setMessage(describe(e)));
    },
    [refresh],
  );

  const stopRecording = useCallback(async () => {
    const active = recorder.current;
    if (!active) return;
    recorder.current = null;
    setStatus('saving');
    try {
      const recording = await active.stop();
      if (recording.samples.length === 0) throw new Error('No audio was captured. Please try again.');
      const createdAt = Date.now();
      await store(
        {
          id: newId(createdAt),
          name: `Take ${new Date(createdAt).toLocaleString()}`,
          createdAt,
          seconds: recording.samples.length / recording.sampleRate,
        },
        recording,
      );
    } catch (e) {
      setMessage(describe(e));
    } finally {
      setLevel(0);
      setStatus('idle');
    }
  }, [store]);

  const newId = (createdAt: number) => `${createdAt}-${Math.random().toString(36).slice(2, 8)}`;

  const upload = async (file: File) => {
    stopPlaying();
    setMessage('');
    setStatus('saving');
    try {
      const recording = await importFile(file);
      const createdAt = Date.now();
      await store(
        { id: newId(createdAt), name: file.name, createdAt, seconds: recording.samples.length / recording.sampleRate },
        recording,
      );
    } catch (e) {
      setMessage(describe(e));
    } finally {
      setStatus('idle');
    }
  };

  // iOS pauses audio in the background, so keep what we have.
  useEffect(() => {
    const onHide = () => {
      if (document.hidden) void stopRecording();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [stopRecording]);

  const startRecording = async () => {
    stopPlaying();
    setMessage('');
    setSeconds(0);
    setStatus('starting');
    try {
      recorder.current = await Recorder.start({
        onLevel: (peak, elapsed) => {
          setLevel(peak);
          setSeconds(elapsed);
          if (elapsed >= MAX_SECONDS) void stopRecording();
        },
        onInterrupted: () => void stopRecording(),
      });
      setStatus('recording');
      void navigator.storage?.persist?.();
    } catch (e) {
      setMessage(describe(e));
      setStatus('idle');
    }
  };

  const togglePlay = (id: string) => {
    const wasPlaying = playingId === id;
    stopPlaying();
    if (wasPlaying) return;
    setMessage('');
    setPlayingId(id);
    stopPlayback.current = play(
      () => loadAudio(id),
      () => setPlayingId(null),
      (e) => {
        setPlayingId(null);
        setMessage(describe(e));
      },
    );
  };

  const remove = async (take: TakeInfo) => {
    if (!window.confirm(`Permanently delete "${take.name}"?`)) return;
    stopPlaying();
    try {
      await deleteTake(take.id);
      if (analyzing?.id === take.id) setAnalyzing(null);
      await refresh();
    } catch (e) {
      setMessage(describe(e));
    }
  };

  const recording = status === 'recording';

  return (
    <>
      <section className="panel transport">
        <div className="clock">{formatTime(seconds)}</div>
        <div className="meter" aria-hidden="true">
          <div style={{ width: `${Math.min(1, level) * 100}%` }} />
        </div>
        <button
          className={recording ? 'record active' : 'record'}
          disabled={status === 'starting' || status === 'saving' || unsaved !== null}
          onClick={recording ? () => void stopRecording() : () => void startRecording()}
        >
          {{ idle: 'Record', starting: 'Starting…', recording: 'Stop', saving: 'Saving…' }[status]}
        </button>
        <label className="upload">
          Upload audio
          <input
            type="file"
            accept="audio/*,.wav,.m4a,.mp3,.aac,.caf"
            disabled={status !== 'idle' || unsaved !== null}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void upload(file);
            }}
          />
        </label>
        {message && <p role="alert" className="missing">{message}</p>}
        {unsaved && (
          <div className="actions">
            <button onClick={() => void store(unsaved.info, unsaved.recording)}>Retry save</button>
            <button
              onClick={() => {
                if (!window.confirm('Discard this unsaved take?')) return;
                setUnsaved(null);
                setMessage('');
              }}
            >
              Discard
            </button>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Takes</h2>
        {takes.length === 0 ? (
          <p>No recordings yet.</p>
        ) : (
          <ul>
            {takes.map((take) => (
              <li key={take.id}>
                <span>
                  {take.name}
                  <small>{formatTime(take.seconds)}</small>
                </span>
                <span className="actions">
                  <button className="analyze" disabled={status !== 'idle'} onClick={() => setAnalyzing(take)}>
                    Analyze &amp; AutoMix
                  </button>
                  <button disabled={status !== 'idle'} onClick={() => togglePlay(take.id)}>
                    {playingId === take.id ? 'Stop' : 'Play'}
                  </button>
                  <button disabled={status !== 'idle'} onClick={() => void remove(take)}>
                    Delete
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {analyzing && (
        <AutoMixPanel
          key={analyzing.id}
          take={analyzing}
          blocked={status !== 'idle' || playingId !== null}
          onBeforePlay={stopPlaying}
          onSaved={() => void refresh()}
          onClose={() => setAnalyzing(null)}
        />
      )}
    </>
  );
}
