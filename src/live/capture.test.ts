import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Capture } from './capture';

interface FakeTrack {
  stop: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  emit: (event: string) => void;
  listenerCount: (event: string) => number;
}

function makeTrack(): FakeTrack {
  const listeners = new Map<string, Set<() => void>>();
  return {
    stop: vi.fn(),
    addEventListener: vi.fn((event: string, fn: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    }),
    removeEventListener: vi.fn((event: string, fn: () => void) => {
      listeners.get(event)?.delete(fn);
    }),
    emit: (event: string) => listeners.get(event)?.forEach((fn) => fn()),
    listenerCount: (event: string) => listeners.get(event)?.size ?? 0,
  };
}

function makeStream(tracks: FakeTrack[]) {
  return {
    getVideoTracks: () => tracks,
    getTracks: () => tracks,
  } as unknown as MediaStream;
}

interface FakeCtx {
  drawImage: ReturnType<typeof vi.fn>;
  getImageData: ReturnType<typeof vi.fn>;
}

function makeCanvas(ctx: FakeCtx | null) {
  return {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  };
}

function makeVideo() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    muted: false,
    playsInline: false,
    srcObject: null as MediaStream | null,
    videoWidth: 0,
    videoHeight: 0,
    play: vi.fn(() => Promise.resolve()),
    addEventListener: vi.fn((event: string, fn: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    }),
    removeEventListener: vi.fn((event: string, fn: () => void) => {
      listeners.get(event)?.delete(fn);
    }),
    emit: (event: string) => listeners.get(event)?.forEach((fn) => fn()),
    listenerCount: (event: string) => listeners.get(event)?.size ?? 0,
  };
}

let video: ReturnType<typeof makeVideo>;
let ctxs: FakeCtx[];
let getDisplayMedia: ReturnType<typeof vi.fn>;

beforeEach(() => {
  video = makeVideo();
  ctxs = [];
  getDisplayMedia = vi.fn();
  vi.stubGlobal('document', {
    createElement: (tag: string) => {
      if (tag === 'video') return video;
      const ctx: FakeCtx = {
        drawImage: vi.fn(),
        getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4),
          width: w,
          height: h,
        })),
      };
      ctxs.push(ctx);
      return makeCanvas(ctx);
    },
  });
  vi.stubGlobal('navigator', {
    mediaDevices: { getDisplayMedia },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Capture', () => {
  it('ignores duplicate start calls while a permission prompt is pending', async () => {
    const track = makeTrack();
    let resolvePrompt!: (s: MediaStream) => void;
    getDisplayMedia.mockReturnValue(
      new Promise<MediaStream>((resolve) => {
        resolvePrompt = resolve;
      }),
    );

    const cap = new Capture();
    const first = cap.start(() => {});
    const second = cap.start(() => {});
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);

    resolvePrompt(makeStream([track]));
    await Promise.all([first, second]);
    expect(cap.streaming).toBe(true);
    expect(cap.active).toBe(false);

    video.videoWidth = 1280;
    video.videoHeight = 720;
    expect(cap.active).toBe(true);
  });

  it('stops a stream immediately if stop() was called before getDisplayMedia resolved', async () => {
    const track = makeTrack();
    let resolvePrompt!: (s: MediaStream) => void;
    getDisplayMedia.mockReturnValue(
      new Promise<MediaStream>((resolve) => {
        resolvePrompt = resolve;
      }),
    );

    const cap = new Capture();
    const starting = cap.start(() => {});
    cap.stop();
    resolvePrompt(makeStream([track]));
    await starting;

    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(cap.streaming).toBe(false);
    expect(video.srcObject).toBeNull();
  });

  it('throws and stops tracks when a stream has no video track', async () => {
    const audioOnly = makeTrack();
    const emptyVideoStream = {
      getVideoTracks: () => [],
      getTracks: () => [audioOnly],
    } as unknown as MediaStream;
    getDisplayMedia.mockResolvedValue(emptyVideoStream);

    const cap = new Capture();
    await expect(cap.start(() => {})).rejects.toThrow(/No video track/);
    expect(audioOnly.stop).toHaveBeenCalledTimes(1);
    expect(cap.streaming).toBe(false);
  });

  it('removes listeners on stop and notifies onReady when metadata arrives', async () => {
    const track = makeTrack();
    getDisplayMedia.mockResolvedValue(makeStream([track]));
    const onEnded = vi.fn();
    const onReady = vi.fn();

    const cap = new Capture();
    await cap.start(onEnded, onReady);
    expect(track.listenerCount('ended')).toBe(1);
    expect(video.listenerCount('loadedmetadata')).toBe(1);
    expect(video.listenerCount('resize')).toBe(1);

    video.emit('loadedmetadata');
    expect(onReady).toHaveBeenCalledTimes(1);

    cap.stop();
    expect(track.listenerCount('ended')).toBe(0);
    expect(video.listenerCount('loadedmetadata')).toBe(0);
    expect(video.listenerCount('resize')).toBe(0);

    // stale ended event after stop must not invoke callback
    track.emit('ended');
    expect(onEnded).not.toHaveBeenCalled();
  });

  it('clamps grabBoard source coordinates and rejects empty or negative crops', async () => {
    const track = makeTrack();
    getDisplayMedia.mockResolvedValue(makeStream([track]));
    const cap = new Capture();
    await cap.start(() => {});
    video.videoWidth = 1000;
    video.videoHeight = 500;

    expect(cap.grabBoard({ x: -0.5, y: 0, w: 0.4, h: 0.4 })).toBeNull();
    expect(cap.grabBoard({ x: 0.5, y: 0.5, w: 0, h: 0.2 })).toBeNull();
    expect(cap.grabFrame(0)).toBeNull();

    const board = cap.grabBoard({ x: -0.1, y: 0.8, w: 0.4, h: 0.4 });
    expect(board).not.toBeNull();
    const args = ctxs[0].drawImage.mock.calls[0];
    expect(args[0]).toBe(video);
    expect(args[1]).toBeCloseTo(0, 5);
    expect(args[2]).toBeCloseTo(400, 5);
    expect(args[3]).toBeCloseTo(300, 5);
    expect(args[4]).toBeCloseTo(100, 5);
    expect(args.slice(5)).toEqual([0, 0, 256, 256]);
  });

  it('returns null when canvas 2d context is unavailable', async () => {
    vi.stubGlobal('document', {
      createElement: (tag: string) => (tag === 'video' ? video : makeCanvas(null)),
    });
    const track = makeTrack();
    getDisplayMedia.mockResolvedValue(makeStream([track]));
    const cap = new Capture();
    await cap.start(() => {});
    video.videoWidth = 640;
    video.videoHeight = 480;

    expect(cap.grabFrame()).toBeNull();
    expect(cap.grabBoard({ x: 0, y: 0, w: 0.5, h: 0.5 })).toBeNull();
  });
});
