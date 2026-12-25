import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playChessSound, resetSoundContext, type ChessSoundKind } from './sounds';

interface FakeAudioNode {
  connect: ReturnType<typeof vi.fn>;
}

function createFakeAudioContext(state: AudioContextState = 'running') {
  const oscillators: Array<{
    type: OscillatorType;
    frequency: { setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn> };
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];

  const gains: Array<{
    gain: {
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
  }> = [];

  const resume = vi.fn(() => Promise.resolve());
  const destination: FakeAudioNode = { connect: vi.fn() };

  const ctx = {
    state,
    currentTime: 1.5,
    destination,
    resume,
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'sine' as OscillatorType,
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => {
      const gain = {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
      gains.push(gain);
      return gain;
    }),
  };

  return { ctx, oscillators, gains, resume };
}

describe('playChessSound', () => {
  const originalAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
  const originalWebkit = (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext;

  beforeEach(() => {
    resetSoundContext();
  });

  afterEach(() => {
    (globalThis as { AudioContext?: unknown }).AudioContext = originalAudioContext;
    (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext = originalWebkit;
    resetSoundContext();
  });

  it('is a silent no-op when AudioContext is unavailable', () => {
    (globalThis as { AudioContext?: unknown }).AudioContext = undefined;
    (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext = undefined;

    expect(() => playChessSound('move', true)).not.toThrow();
    expect(() => playChessSound('drillSuccess', true)).not.toThrow();
  });

  it('does not construct or use AudioContext when enabled is false', () => {
    const ctor = vi.fn();
    (globalThis as { AudioContext?: unknown }).AudioContext = ctor;

    playChessSound('move', false);
    playChessSound('capture', false);

    expect(ctor).not.toHaveBeenCalled();
  });

  it('synthesizes every sound kind and reuses a lazy singleton AudioContext', () => {
    const fake = createFakeAudioContext('running');
    const ctor = vi.fn(function () {
      return fake.ctx;
    });
    (globalThis as { AudioContext?: unknown }).AudioContext = ctor;

    const kinds: ChessSoundKind[] = [
      'move',
      'capture',
      'check',
      'castle',
      'promote',
      'gameEnd',
      'drillSuccess',
      'drillFail',
    ];

    for (const kind of kinds) {
      playChessSound(kind, true);
    }

    expect(ctor).toHaveBeenCalledTimes(1);
    expect(fake.oscillators.length).toBeGreaterThanOrEqual(kinds.length);
    for (const osc of fake.oscillators) {
      expect(osc.start).toHaveBeenCalledTimes(1);
      expect(osc.stop).toHaveBeenCalledTimes(1);
    }
  });

  it('resumes a suspended AudioContext automatically', () => {
    const fake = createFakeAudioContext('suspended');
    (globalThis as { AudioContext?: unknown }).AudioContext = vi.fn(function () {
      return fake.ctx;
    });

    playChessSound('check', true);
    expect(fake.resume).toHaveBeenCalledTimes(1);
  });

  it('swallows unexpected Web Audio errors gracefully', () => {
    (globalThis as { AudioContext?: unknown }).AudioContext = vi.fn(function () {
      throw new Error('NotAllowedError');
    });

    expect(() => playChessSound('move', true)).not.toThrow();
  });
});
