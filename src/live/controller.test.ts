import { Chess } from 'chess.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveController } from './controller';
import { calibrate, readScreen, type Img } from './recognizer';
import { START, page, render, rows } from './testHelpers';

function makeCanvas(width = 800, height = 450) {
  const listeners = new Map<string, Set<(e: PointerEvent) => void>>();
  const classes = new Set<string>();
  const ctx = {
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    putImageData: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 })),
  };
  return {
    width,
    height,
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      toggle: (c: string, force?: boolean) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c: string) => classes.has(c),
    },
    getContext: vi.fn(() => ctx),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 225 }),
    setPointerCapture: vi.fn(),
    addEventListener: vi.fn((event: string, fn: (e: PointerEvent) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    }),
    removeEventListener: vi.fn((event: string, fn: (e: PointerEvent) => void) => {
      listeners.get(event)?.delete(fn);
    }),
    emit: (event: string, e: Partial<PointerEvent> = {}) => {
      listeners.get(event)?.forEach((fn) => fn(e as PointerEvent));
    },
    toBlob: vi.fn((cb: (b: Blob | null) => void) => cb(new Blob(['png'], { type: 'image/png' }))),
  };
}

let createdWorkers: { terminate: ReturnType<typeof vi.fn>; onerror: (() => void) | null }[];
let revokedUrls: string[];
let anchors: { href: string; download: string; click: ReturnType<typeof vi.fn> }[];
let storage: Map<string, string>;

beforeEach(() => {
  createdWorkers = [];
  revokedUrls = [];
  anchors = [];
  storage = new Map();
  let urlSeq = 0;

  const video = {
    muted: false,
    playsInline: false,
    srcObject: null as MediaStream | null,
    videoWidth: 800,
    videoHeight: 450,
    play: vi.fn(() => Promise.resolve()),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };

  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
  });
  vi.stubGlobal('document', {
    hidden: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    createElement: (tag: string) => {
      if (tag === 'video') return video;
      if (tag === 'a') {
        const a = { href: '', download: '', click: vi.fn() };
        anchors.push(a);
        return a;
      }
      return makeCanvas();
    },
  });
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('ImageData', class ImageData {
    data: Uint8ClampedArray;
    width: number;
    height: number;
    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data;
      this.width = width;
      this.height = height;
    }
  });
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => `blob:test-${++urlSeq}`),
    revokeObjectURL: vi.fn((u: string) => revokedUrls.push(u)),
  });
  vi.stubGlobal(
    'Worker',
    class FakeWorker {
      onmessage: (() => void) | null = null;
      onerror: (() => void) | null = null;
      terminate = vi.fn();
      constructor() {
        createdWorkers.push(this);
      }
    },
  );
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getDisplayMedia: vi.fn(async () => ({
        getVideoTracks: () => [
          {
            stop: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          },
        ],
        getTracks: () => [
          {
            stop: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          },
        ],
      })),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function withInternalCapture(
  ctrl: LiveController,
  frame: Img,
  board: Img,
) {
  const internal = ctrl as unknown as {
    capture: {
      streaming: boolean;
      active: boolean;
      video: { videoWidth: number; videoHeight: number };
      grabFrame: () => Img | null;
      grabBoard: () => Img | null;
      stop: () => void;
    };
    tick: () => void;
  };
  const fake = {
    streaming: true,
    active: true,
    video: { videoWidth: frame.width, videoHeight: frame.height },
    grabFrame: () => frame,
    grabBoard: () => board,
    stop: vi.fn(() => {
      fake.streaming = false;
      fake.active = false;
    }),
  };
  internal.capture = fake;
  return internal;
}

describe('LiveController', () => {
  it('terminates the worker and revokes its blob URL on unmount and worker error', () => {
    vi.useFakeTimers();
    const ctrl = new LiveController();
    ctrl.mount();
    expect(createdWorkers).toHaveLength(1);
    expect(revokedUrls).toEqual([]);

    createdWorkers[0].onerror?.();
    expect(createdWorkers[0].terminate).toHaveBeenCalledTimes(1);
    expect(revokedUrls).toEqual(['blob:test-1']);

    ctrl.unmount();
  });

  it('resets session state on stop (including guessedTurn and region)', () => {
    const ctrl = new LiveController();
    const startImg = render(START);
    const frameImg = page(800, 450, startImg, 40, 20, 400);
    const internal = withInternalCapture(ctrl, frameImg, startImg) as unknown as {
      guessedTurn: boolean;
      region: object | null;
      boardFound: boolean;
      message: string;
      selecting: boolean;
      lastImg: Img | null;
      currentFen: string | null;
    };
    internal.guessedTurn = true;
    internal.region = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
    internal.boardFound = true;
    internal.message = 'Some message';
    internal.selecting = true;
    internal.lastImg = startImg;
    internal.currentFen = new Chess().fen();

    ctrl.stop();
    const state = ctrl.getState();
    expect(state.guessedTurn).toBe(false);
    expect(state.boardFound).toBe(false);
    expect(state.selecting).toBe(false);
    expect(state.canSnapshot).toBe(false);
    expect(state.status).toBe('Not sharing');
  });

  it('reports helpful messages from calibrateNow when no region or image is available', () => {
    const ctrl = new LiveController();
    const startImg = render(START);
    const frameImg = page(800, 450, startImg, 40, 20, 400);
    const internal = withInternalCapture(ctrl, frameImg, startImg);

    ctrl.calibrateNow();
    expect(ctrl.getState().status).toMatch(/No board region yet/);

    (internal as unknown as { region: object }).region = { x: 0, y: 0, w: 0.5, h: 0.5 };
    internal.capture.grabBoard = () => null as unknown as Img;
    ctrl.calibrateNow();
    expect(ctrl.getState().status).toMatch(/Could not read the board region/);
  });

  it('allows snapshot even before calibration when a board image was captured', () => {
    vi.useFakeTimers();
    const ctrl = new LiveController();
    const startImg = render(START);
    (ctrl as unknown as { lastImg: Img }).lastImg = startImg;

    ctrl.snapshot();
    expect(anchors.some((a) => a.download.endsWith('.json'))).toBe(true);
    expect(anchors.some((a) => a.download.endsWith('.png'))).toBe(true);
  });

  it('preserves the new-style message in findBoardNow when switching to an unseen flat board', () => {
    const green = render(START);
    const brown = render(START, { light: [240, 217, 181], dark: [181, 136, 99] });
    const brownFrame = page(800, 450, brown, 40, 20, 400);
    const ctrl = new LiveController();
    const internal = withInternalCapture(ctrl, brownFrame, brown) as unknown as {
      calibration: ReturnType<typeof calibrate> | null;
      calibrations: ReturnType<typeof calibrate>[];
    };
    const greenCal = calibrate(green);
    internal.calibrations = [greenCal];
    internal.calibration = greenCal;

    ctrl.findBoardNow();
    expect(ctrl.getState().calibrated).toBe(false);
    expect(ctrl.getState().status).toMatch(/New board style/);
  });

  it('clears the learning prompt immediately when auto-calibration succeeds', () => {
    const startImg = render(START);
    const frameImg = page(800, 450, startImg, 40, 20, 400);
    const ctrl = new LiveController();
    const internal = withInternalCapture(ctrl, frameImg, startImg) as unknown as {
      tick: () => void;
      message: string;
    };
    internal.message = 'Show the starting position once so the pieces can be learned';

    internal.tick();
    expect(ctrl.getState().calibrated).toBe(true);
    expect(ctrl.getState().status).toBe('Watching the board');
  });

  it('does not re-calibrate on the starting position when only one square is unknown', () => {
    const startImg = render(START);
    const occludedStart = {
      data: new Uint8ClampedArray(startImg.data),
      width: startImg.width,
      height: startImg.height,
    };
    // paint an overlay blob over e2 (row 6, col 4) so it reads as unknown
    for (let y = 6 * 32 + 4; y < 6 * 32 + 28; y++) {
      for (let x = 4 * 32 + 4; x < 4 * 32 + 28; x++) {
        const i = (y * 256 + x) * 4;
        occludedStart.data[i] = 220;
        occludedStart.data[i + 1] = 30;
        occludedStart.data[i + 2] = 30;
      }
    }
    const cal = calibrate(startImg);
    const screen = readScreen(occludedStart, cal);
    expect(screen.unknown[6 * 8 + 4]).toBe(true);
    expect(screen.unknown.filter(Boolean)).toHaveLength(1);

    const frameImg = page(800, 450, occludedStart, 40, 20, 400);
    const ctrl = new LiveController();
    const internal = withInternalCapture(ctrl, frameImg, occludedStart) as unknown as {
      tick: () => void;
      calibration: ReturnType<typeof calibrate> | null;
      calibrations: ReturnType<typeof calibrate>[];
      autoCalibrate: () => boolean;
    };
    internal.calibrations = [cal];
    internal.calibration = cal;
    const spy = vi.spyOn(internal, 'autoCalibrate');

    internal.tick();
    expect(spy).not.toHaveBeenCalled();
  });

  it('re-calibrates and skips processing the stale screen when start position is misread', () => {
    const startImg = render(START);
    const wood = { light: [222, 184, 135] as [number, number, number], dark: [140, 98, 60] as [number, number, number] };
    const woodStart = render(START, { ...wood, texture: 10 });
    const wrongCal = calibrate(startImg);
    const frameImg = page(800, 450, woodStart, 40, 20, 400);
    const ctrl = new LiveController();
    const emitted: unknown[] = [];
    ctrl.setOnPosition((p) => emitted.push(p));

    const internal = withInternalCapture(ctrl, frameImg, woodStart) as unknown as {
      tick: () => void;
      calibration: ReturnType<typeof calibrate> | null;
      calibrations: ReturnType<typeof calibrate>[];
      region: { x: number; y: number; w: number; h: number } | null;
      manualRegion: boolean;
      message: string;
    };
    internal.calibrations = [wrongCal];
    internal.calibration = wrongCal;
    internal.region = { x: 40 / 800, y: 20 / 450, w: 400 / 800, h: 400 / 450 };
    internal.manualRegion = true;
    internal.message = 'old error';

    // swap P and R templates so outer ranks still look occupied (looksLikeStart = true) but misread
    wrongCal.templates = {
      ...wrongCal.templates,
      P: wrongCal.templates.R,
      R: wrongCal.templates.P,
    };
    internal.tick();
    expect(internal.calibration).not.toBe(wrongCal);
    expect(internal.message).toBe('');
    expect(emitted).toHaveLength(0);
  });

  it('uses currentFen in flipTurn and clears any prior illegal-turn error', () => {
    const ctrl = new LiveController();
    const start = new Chess();
    start.move('e4');
    const e4Fen = start.fen();
    const emitted: { fen: string; flipped: boolean; guessedTurn: boolean }[] = [];
    ctrl.setOnPosition((p) => emitted.push(p));

    const internal = ctrl as unknown as {
      currentFen: string | null;
      lastReading: { highlighted: [number, number][]; grid: (string | null)[][] } | null;
      lastFlipped: boolean;
      message: string;
    };
    internal.currentFen = e4Fen;
    internal.lastFlipped = false;
    // deliberately corrupt lastReading grid to confirm flipTurn reads from currentFen
    internal.lastReading = {
      highlighted: [],
      grid: rows('8/8/8/8/8/8/8/8'),
    };
    internal.message = 'That side to move would make the position illegal';

    ctrl.flipTurn();
    expect(emitted).toHaveLength(1);
    expect(emitted[0].fen.split(' ')[0]).toBe(e4Fen.split(' ')[0]);
    expect(emitted[0].fen.split(' ')[1]).toBe('w');
    expect(emitted[0].guessedTurn).toBe(false);
    expect(internal.message).toBe('');
  });

  it('cancels manual selection via cancelSelect and pointercancel, and clamps dragged regions', () => {
    const ctrl = new LiveController();
    const frameImg = page(800, 450, render(START), 40, 20, 400);
    const internal = withInternalCapture(ctrl, frameImg, render(START)) as unknown as {
      region: { x: number; y: number; w: number; h: number } | null;
      dragStart: object | null;
    };
    const canvas = makeCanvas(800, 450);
    ctrl.attachPreview(canvas as unknown as HTMLCanvasElement);

    ctrl.selectBoard();
    expect(ctrl.getState().selecting).toBe(true);
    expect(canvas.classList.contains('selecting')).toBe(true);

    ctrl.cancelSelect();
    expect(ctrl.getState().selecting).toBe(false);
    expect(canvas.classList.contains('selecting')).toBe(false);

    // pointercancel clears in-progress drag
    ctrl.selectBoard();
    canvas.emit('pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    expect(internal.dragStart).not.toBeNull();
    canvas.emit('pointercancel');
    expect(internal.dragStart).toBeNull();

    // drag extending beyond canvas edges is clamped inside [0, 1]
    canvas.emit('pointerdown', { pointerId: 2, clientX: 20, clientY: 20 });
    canvas.emit('pointermove', { pointerId: 2, clientX: -200, clientY: -200 });
    canvas.emit('pointerup', { pointerId: 2 });
    expect(internal.region).not.toBeNull();
    expect(internal.region!.x).toBeGreaterThanOrEqual(0);
    expect(internal.region!.y).toBeGreaterThanOrEqual(0);
    expect(internal.region!.x + internal.region!.w).toBeLessThanOrEqual(1);
    expect(internal.region!.y + internal.region!.h).toBeLessThanOrEqual(1);
    expect(ctrl.getState().selecting).toBe(false);
  });
});
