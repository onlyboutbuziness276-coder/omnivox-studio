type SessionType = 'auto' | 'playback' | 'play-and-record';

/**
 * Safari-only hint. "playback" lets audio play with the iPhone's silent switch on.
 * Browsers without the API ignore this.
 */
export function setAudioSession(type: SessionType): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = type;
}
