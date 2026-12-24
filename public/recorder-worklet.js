// Runs on the audio thread. Copies raw microphone samples, unprocessed.
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(2048);
    this.length = 0;
    this.stopped = false;
    this.port.onmessage = (event) => {
      if (event.data !== 'stop') return;
      this.flush();
      this.stopped = true;
      this.port.postMessage({ type: 'done' });
    };
  }

  flush() {
    if (this.length === 0) return;
    const samples = this.buffer.slice(0, this.length);
    this.port.postMessage({ type: 'chunk', samples }, [samples.buffer]);
    this.length = 0;
  }

  process(inputs) {
    if (this.stopped) return false;
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    if (this.length + channel.length > this.buffer.length) this.flush();
    this.buffer.set(channel, this.length);
    this.length += channel.length;
    return true;
  }
}

registerProcessor('recorder-processor', RecorderProcessor);
