export type ChessSoundKind =
  | 'move'
  | 'capture'
  | 'check'
  | 'castle'
  | 'promote'
  | 'gameEnd'
  | 'drillSuccess'
  | 'drillFail';

type AudioContextCtor = new () => AudioContext;

let sharedAudioContext: AudioContext | null = null;

function getAudioContextConstructor(): AudioContextCtor | null {
  if (typeof globalThis === 'undefined') return null;
  const g = globalThis as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

function getAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;

  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    try {
      sharedAudioContext = new Ctor();
    } catch {
      return null;
    }
  }

  if (sharedAudioContext.state === 'suspended' && typeof sharedAudioContext.resume === 'function') {
    sharedAudioContext.resume().catch(() => {});
  }

  return sharedAudioContext;
}

/** Resets the lazy singleton AudioContext (useful for test isolation). */
export function resetSoundContext(): void {
  sharedAudioContext = null;
}

function playTone(
  ctx: AudioContext,
  options: {
    type: OscillatorType;
    startFreq: number;
    endFreq?: number;
    startTime: number;
    duration: number;
    peakGain: number;
  }
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = options.type;
  osc.frequency.setValueAtTime(options.startFreq, options.startTime);
  if (options.endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, options.endFreq),
      options.startTime + options.duration
    );
  }

  gain.gain.setValueAtTime(0.0001, options.startTime);
  gain.gain.linearRampToValueAtTime(options.peakGain, options.startTime + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, options.startTime + options.duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(options.startTime);
  osc.stop(options.startTime + options.duration + 0.01);
}

/**
 * Plays a subtle, synthesized Web Audio chess sound effect.
 * Completely silent no-op when `enabled` is false or Web Audio is unavailable.
 */
export function playChessSound(kind: ChessSoundKind, enabled: boolean): void {
  if (!enabled) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const t = ctx.currentTime;
    switch (kind) {
      case 'move':
        // Subtle warm wooden tap
        playTone(ctx, { type: 'triangle', startFreq: 185, endFreq: 92, startTime: t, duration: 0.065, peakGain: 0.14 });
        break;
      case 'capture':
        // Crisper wooden snap + low thud
        playTone(ctx, { type: 'triangle', startFreq: 260, endFreq: 85, startTime: t, duration: 0.08, peakGain: 0.18 });
        playTone(ctx, { type: 'sine', startFreq: 420, endFreq: 150, startTime: t + 0.005, duration: 0.045, peakGain: 0.08 });
        break;
      case 'check':
        // Subtle resonant ping
        playTone(ctx, { type: 'sine', startFreq: 660, endFreq: 520, startTime: t, duration: 0.16, peakGain: 0.12 });
        playTone(ctx, { type: 'triangle', startFreq: 210, endFreq: 100, startTime: t, duration: 0.06, peakGain: 0.1 });
        break;
      case 'castle':
        // Soft double tap for king + rook
        playTone(ctx, { type: 'triangle', startFreq: 180, endFreq: 95, startTime: t, duration: 0.06, peakGain: 0.13 });
        playTone(ctx, { type: 'triangle', startFreq: 210, endFreq: 105, startTime: t + 0.075, duration: 0.065, peakGain: 0.13 });
        break;
      case 'promote':
        // Warm ascending two-note chime
        playTone(ctx, { type: 'sine', startFreq: 440, startTime: t, duration: 0.11, peakGain: 0.1 });
        playTone(ctx, { type: 'sine', startFreq: 659.25, startTime: t + 0.08, duration: 0.18, peakGain: 0.11 });
        break;
      case 'gameEnd':
        // Calm Zen resolution chord
        playTone(ctx, { type: 'sine', startFreq: 392, startTime: t, duration: 0.35, peakGain: 0.09 });
        playTone(ctx, { type: 'sine', startFreq: 493.88, startTime: t + 0.05, duration: 0.35, peakGain: 0.08 });
        playTone(ctx, { type: 'sine', startFreq: 587.33, startTime: t + 0.1, duration: 0.4, peakGain: 0.08 });
        break;
      case 'drillSuccess':
        // Bright uplifting triad chime
        playTone(ctx, { type: 'sine', startFreq: 523.25, startTime: t, duration: 0.12, peakGain: 0.1 });
        playTone(ctx, { type: 'sine', startFreq: 659.25, startTime: t + 0.08, duration: 0.14, peakGain: 0.11 });
        playTone(ctx, { type: 'sine', startFreq: 783.99, startTime: t + 0.16, duration: 0.22, peakGain: 0.1 });
        break;
      case 'drillFail':
        // Soft muted descending tone
        playTone(ctx, { type: 'triangle', startFreq: 240, endFreq: 165, startTime: t, duration: 0.18, peakGain: 0.11 });
        break;
    }
  } catch {
    // Ignore audio scheduling failures in restricted environments
  }
}
