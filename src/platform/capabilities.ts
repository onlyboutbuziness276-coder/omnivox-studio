export interface Capability {
  name: string;
  supported: boolean;
}

/** Reports which browser APIs exist. It does not open the microphone. */
export function detectCapabilities(): Capability[] {
  return [
    { name: 'Secure connection (HTTPS)', supported: window.isSecureContext },
    { name: 'Microphone access', supported: !!navigator.mediaDevices?.getUserMedia },
    { name: 'Web Audio', supported: 'AudioContext' in window },
    { name: 'AudioWorklet', supported: 'AudioWorkletNode' in window },
    { name: 'Device storage (IndexedDB)', supported: 'indexedDB' in window },
  ];
}
