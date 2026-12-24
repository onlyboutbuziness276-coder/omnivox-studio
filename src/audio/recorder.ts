import { setAudioSession } from './audioSession';

export interface Recording {
  samples: Float32Array;
  sampleRate: number;
}

export interface RecorderEvents {
  /** Peak level of the latest block, 0 to 1. */
  onLevel(peak: number, seconds: number): void;
  /** The system took the microphone away (call, unplugged device). */
  onInterrupted(): void;
}

export class Recorder {
  private chunks: Float32Array[] = [];
  private length = 0;
  private finished: (() => void) | null = null;

  private constructor(
    private context: AudioContext,
    private stream: MediaStream,
    private node: AudioWorkletNode,
    events: RecorderEvents,
  ) {
    node.port.onmessage = ({ data }) => {
      if (data.type === 'done') {
        this.finished?.();
        return;
      }
      const samples = data.samples as Float32Array;
      this.chunks.push(samples);
      this.length += samples.length;
      let peak = 0;
      for (const s of samples) peak = Math.max(peak, Math.abs(s));
      events.onLevel(peak, this.length / context.sampleRate);
    };
    stream.getAudioTracks()[0]?.addEventListener('ended', () => events.onInterrupted());
  }

  /** Call directly from a tap: iOS only starts audio after a user gesture. */
  static async start(events: RecorderEvents): Promise<Recorder> {
    setAudioSession('play-and-record');
    const context = new AudioContext();
    void context.resume();
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      await context.audioWorklet.addModule(`${import.meta.env.BASE_URL}recorder-worklet.js`);
      if (context.state !== 'running') await context.resume();

      const node = new AudioWorkletNode(context, 'recorder-processor', {
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      const recorder = new Recorder(context, stream, node, events);
      // A muted output keeps the graph running without monitoring the mic.
      const mute = context.createGain();
      mute.gain.value = 0;
      context.createMediaStreamSource(stream).connect(node).connect(mute).connect(context.destination);
      return recorder;
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      void context.close();
      setAudioSession('auto');
      throw error;
    }
  }

  async stop(): Promise<Recording> {
    await new Promise<void>((resolve) => {
      // If iOS has suspended audio, "done" may never arrive.
      const timeout = setTimeout(resolve, 1000);
      this.finished = () => {
        clearTimeout(timeout);
        resolve();
      };
      this.node.port.postMessage('stop');
    });

    const samples = new Float32Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      samples.set(chunk, offset);
      offset += chunk.length;
    }
    const { sampleRate } = this.context;

    this.node.port.onmessage = null;
    this.stream.getTracks().forEach((track) => track.stop());
    await this.context.close();
    setAudioSession('auto');
    return { samples, sampleRate };
  }
}
