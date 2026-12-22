import { afterEach, describe, expect, it } from 'vitest';
import { analyzeFullGame, generateGamePositions, gradeGamePositions } from './gameReviewer';
import { START_FEN } from './sessions';

const originalWorker = (globalThis as { Worker?: unknown }).Worker;
afterEach(() => {
  (globalThis as { Worker?: unknown }).Worker = originalWorker;
});

class FakeReviewWorker {
  static mode: 'ok' | 'hang-init' | 'hang-search' | 'error' = 'ok';
  listeners = new Map<string, Set<(e: unknown) => void>>();
  terminated = false;
  onmessage: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;

  addEventListener(type: string, fn: (e: unknown) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.get(type)?.delete(fn);
  }
  emit(type: string, data: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn(data);
  }
  postMessage(cmd: string) {
    if (cmd === 'uci') {
      if (FakeReviewWorker.mode === 'hang-init') return;
      if (FakeReviewWorker.mode === 'error') {
        queueMicrotask(() => this.emit('error', new Event('error')));
        return;
      }
      queueMicrotask(() => this.emit('message', { data: 'uciok' }));
    } else if (cmd.startsWith('go')) {
      if (FakeReviewWorker.mode === 'hang-search') return;
      queueMicrotask(() => {
        this.emit('message', { data: 'info depth 10 score cp 50 pv e2e4' });
        this.emit('message', { data: 'bestmove e2e4' });
      });
    }
  }
  terminate() {
    this.terminated = true;
  }
}

describe('generateGamePositions', () => {
  it('generates sequential FENs for a game', () => {
    const moves = ['e4', 'e5', 'Nf3'];
    const positions = generateGamePositions(moves, START_FEN);
    expect(positions).toHaveLength(4);
    expect(positions[0]).toBe(START_FEN);
    expect(positions[1]).toContain('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq');
  });

  it('stops if an illegal move is encountered', () => {
    const moves = ['e4', 'invalid_move', 'Nf3'];
    const positions = generateGamePositions(moves, START_FEN);
    expect(positions).toHaveLength(2); // START_FEN and e4
  });
});

describe('gradeGamePositions', () => {
  it('grades positions accurately given evaluations', () => {
    const moves = ['e4', 'e5'];
    const positions = generateGamePositions(moves, START_FEN);
    const evals = [
      { score: { cp: 20 }, bestUci: 'e2e4' }, // White plays best move e4
      { score: { cp: 25 }, bestUci: 'e7e5' }, // Black plays best move e5
      { score: { cp: 20 }, bestUci: 'g1f3' },
    ];

    const reviews = gradeGamePositions(positions, moves, evals);
    expect(reviews).toHaveLength(2);
    expect(reviews[0].grade).toBe('best');
    expect(reviews[0].lostPct).toBe(0);
    expect(reviews[1].grade).toBe('best');
    expect(reviews[1].lostPct).toBe(0);
  });

  it('detects a blunder when an evaluation collapses', () => {
    const moves = ['e4', 'f6'];
    const positions = generateGamePositions(moves, START_FEN);
    // White played e4 (good); Black played f6 (blunder giving away 200cp)
    const evals = [
      { score: { cp: 20 }, bestUci: 'e2e4' },
      { score: { cp: 20 }, bestUci: 'e7e5' },
      { score: { cp: 250 }, bestUci: 'd2d4' }, // Black is now down heavily
    ];

    const reviews = gradeGamePositions(positions, moves, evals);
    expect(reviews[0].grade).toBe('best');
    expect(reviews[1].grade).toBe('blunder');
    expect(reviews[1].bestSan).toBe('e5');
    expect(reviews[1].lostPct).toBeGreaterThan(15);
  });

  it('ignores invalid bestUci without throwing', () => {
    const moves = ['e4'];
    const positions = generateGamePositions(moves, START_FEN);
    const evals = [
      { score: { cp: 20 }, bestUci: 'z9z8' },
      { score: { cp: 20 } },
    ];
    const reviews = gradeGamePositions(positions, moves, evals);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].bestSan).toBeUndefined();
  });
});

describe('analyzeFullGame', () => {
  it('scores White and Black checkmate with the winning side orientation', async () => {
    FakeReviewWorker.mode = 'ok';
    (globalThis as { Worker?: unknown }).Worker = FakeReviewWorker;

    // Fool's mate (Black checkmates White on move 2)
    const blackMates = await analyzeFullGame(['f3', 'e5', 'g4', 'Qh4#'], START_FEN, 6);
    expect(blackMates.positionEvals.at(-1)?.score).toEqual({ mate: -1 });
    expect(blackMates.reviews.at(-1)?.lostPct).toBe(0);

    // Scholar's mate (White checkmates Black on move 4)
    const whiteMates = await analyzeFullGame(
      ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'],
      START_FEN,
      6
    );
    expect(whiteMates.positionEvals.at(-1)?.score).toEqual({ mate: 1 });
    expect(whiteMates.reviews.at(-1)?.lostPct).toBe(0);
  });

  it('rejects promptly with AbortError when aborted during init or search', async () => {
    (globalThis as { Worker?: unknown }).Worker = FakeReviewWorker;

    FakeReviewWorker.mode = 'hang-init';
    const initController = new AbortController();
    const initPromise = analyzeFullGame(['e4'], START_FEN, 6, undefined, initController.signal);
    initController.abort();
    await expect(initPromise).rejects.toMatchObject({ name: 'AbortError' });

    FakeReviewWorker.mode = 'hang-search';
    const searchController = new AbortController();
    const searchPromise = analyzeFullGame(['e4'], START_FEN, 6, undefined, searchController.signal);
    await new Promise((r) => setTimeout(r, 10));
    searchController.abort();
    await expect(searchPromise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects when the worker emits an error', async () => {
    FakeReviewWorker.mode = 'error';
    (globalThis as { Worker?: unknown }).Worker = FakeReviewWorker;
    await expect(analyzeFullGame(['e4'], START_FEN, 6)).rejects.toThrow(/worker failed/i);
  });
});
