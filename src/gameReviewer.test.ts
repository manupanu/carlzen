import { afterEach, describe, expect, it } from 'vitest';
import {
  analyzeFullGame,
  generateGamePositions,
  gradeGamePositions,
  type PositionEval,
} from './gameReviewer';
import { START_FEN } from './sessions';

const originalWorker = (globalThis as { Worker?: unknown }).Worker;
afterEach(() => {
  (globalThis as { Worker?: unknown }).Worker = originalWorker;
});

class FakeReviewWorker {
  static mode: 'ok' | 'hang-init' | 'hang-search' | 'error' = 'ok';
  static sentCommands: string[] = [];
  static customResponses: Array<string[]> | null = null;
  static searchIndex = 0;

  listeners = new Map<string, Set<(e: unknown) => void>>();
  terminated = false;
  onmessage: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;

  static reset() {
    FakeReviewWorker.mode = 'ok';
    FakeReviewWorker.sentCommands = [];
    FakeReviewWorker.customResponses = null;
    FakeReviewWorker.searchIndex = 0;
  }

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
    FakeReviewWorker.sentCommands.push(cmd);
    if (cmd === 'uci') {
      if (FakeReviewWorker.mode === 'hang-init') return;
      if (FakeReviewWorker.mode === 'error') {
        queueMicrotask(() => this.emit('error', new Event('error')));
        return;
      }
      queueMicrotask(() => this.emit('message', { data: 'uciok' }));
    } else if (cmd.startsWith('go')) {
      if (FakeReviewWorker.mode === 'hang-search') return;
      const idx = FakeReviewWorker.searchIndex++;
      const scripted = FakeReviewWorker.customResponses?.[idx];
      queueMicrotask(() => {
        if (scripted) {
          for (const line of scripted) {
            this.emit('message', { data: line });
          }
        } else {
          this.emit('message', { data: 'info depth 10 score cp 50 pv e2e4' });
          this.emit('message', { data: 'bestmove e2e4' });
        }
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

  it('uses classifyMoveGrade for book, great, and missed_win grades and attaches motifs when present', () => {
    // Tactical fork position: White can play Nxc7+ forking King and Rook
    const forkFen = 'r1b1kb1r/ppp2ppp/2np1q2/1N2p3/2B1P3/8/PPPP1PPP/R1BQK2R w KQkq - 0 7';
    const positions = generateGamePositions(['Nxc7+'], forkFen);
    const evals: PositionEval[] = [
      {
        score: { cp: 450 },
        bestUci: 'b5c7',
        secondScore: { cp: 50 },
        secondUci: 'e1g1',
        pv: ['b5c7', 'e8d8', 'c7a8'],
      },
      { score: { cp: 450 }, bestUci: 'e8d8' },
    ];

    const reviews = gradeGamePositions(positions, ['Nxc7+'], evals);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].grade).toBe('great');
    expect(reviews[0].motifs).toBeDefined();
    expect(reviews[0].motifs).toContain('fork');

    // Motif-free position omits motifs property on MoveReview
    const bareKingsFen = '4k3/8/8/8/8/8/8/4K3 w - - 0 1';
    const barePositions = generateGamePositions(['Kd2'], bareKingsFen);
    const bareReviews = gradeGamePositions(barePositions, ['Kd2'], [
      { score: { cp: 0 }, bestUci: 'e1d2' },
      { score: { cp: 0 }, bestUci: 'e8d7' },
    ]);
    expect(bareReviews[0].motifs).toBeUndefined();

    // Book grading when bookDepth option is provided
    const bookMoves = ['e4', 'e5'];
    const bookPositions = generateGamePositions(bookMoves, START_FEN);
    const bookEvals: PositionEval[] = [
      { score: { cp: 20 }, bestUci: 'e2e4' },
      { score: { cp: 25 }, bestUci: 'e7e5' },
      { score: { cp: 20 }, bestUci: 'g1f3' },
    ];
    const bookReviews = gradeGamePositions(bookPositions, bookMoves, bookEvals, { bookDepth: 2 });
    expect(bookReviews[0].grade).toBe('book');
    expect(bookReviews[1].grade).toBe('book');
  });
});

describe('analyzeFullGame', () => {
  it('returns empty enriched result when given zero moves', async () => {
    const result = await analyzeFullGame([], START_FEN, 10);
    expect(result).toEqual({
      reviews: [],
      positionEvals: [{ score: { cp: 0 } }],
      phaseSummary: { opening: null, middlegame: null, endgame: null },
      estimatedElo: { white: null, black: null, overall: null },
      keyMoments: [],
      drills: [],
    });
  });

  it('scores White and Black checkmate with the winning side orientation', async () => {
    FakeReviewWorker.reset();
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

  it('uses MultiPV 2, fast book depth, captures secondScore/secondUci/pv, and returns enriched summary & drills', async () => {
    FakeReviewWorker.reset();
    (globalThis as { Worker?: unknown }).Worker = FakeReviewWorker;

    // 1. e4 e5 (in opening book) 2. Nf3 f6?? (out of book blunder)
    const moves = ['e4', 'e5', 'Nf3', 'f6'];
    FakeReviewWorker.customResponses = [
      // pos 0 (White to move, book)
      [
        'info depth 6 multipv 1 score cp 20 pv e2e4 e7e5',
        'info depth 6 multipv 2 score cp 15 pv d2d4 d7d5',
        'bestmove e2e4',
      ],
      // pos 1 (Black to move, book) — note Stockfish scores from side-to-move perspective
      [
        'info depth 6 multipv 1 score cp -20 pv e7e5 g1f3',
        'info depth 6 multipv 2 score cp -30 pv c7c5 g1f3',
        'bestmove e7e5',
      ],
      // pos 2 (White to move, book)
      [
        'info depth 6 multipv 1 score cp 25 pv g1f3 b8c6',
        'info depth 6 multipv 2 score cp 10 pv f1c4 g8f6',
        'bestmove g1f3',
      ],
      // pos 3 (Black to move, non-book: f6 is a blunder, best is Nc6)
      [
        'info depth 12 multipv 1 score cp -25 upperbound pv b8c6',
        'info depth 12 multipv 1 score cp -20 pv b8c6 f1b5',
        'info depth 12 multipv 2 score cp -35 pv g8f6 b1c3',
        'bestmove b8c6',
      ],
      // pos 4 (White to move after f6??)
      [
        'info depth 12 multipv 1 score cp 320 pv f3e5 f6e5',
        'info depth 12 multipv 2 score cp 120 pv f1c4 d7d6',
        'bestmove f3e5',
      ],
    ];

    const result = await analyzeFullGame(moves, START_FEN, 12, undefined, undefined, {
      openingName: 'Custom Italian Test',
      sourceSessionName: 'Club Rapid',
    });

    // MultiPV 2 option was requested
    expect(FakeReviewWorker.sentCommands).toContain('setoption name MultiPV value 2');

    // Book plies (0, 1, 2) used fast depth min(6, 12) = 6; non-book plies (3, 4) used depth 12
    const goCommands = FakeReviewWorker.sentCommands.filter((c) => c.startsWith('go depth'));
    expect(goCommands).toEqual([
      'go depth 6',
      'go depth 6',
      'go depth 6',
      'go depth 12',
      'go depth 12',
    ]);

    // PositionEval captured secondScore, secondUci, and pv with proper side-to-move sign flip
    expect(result.positionEvals[0]).toEqual({
      score: { cp: 20 },
      bestUci: 'e2e4',
      secondScore: { cp: 15 },
      secondUci: 'd2d4',
      pv: ['e2e4', 'e7e5'],
    });
    // Black to move at pos 3: -20cp for Black => +20cp for White; -35cp => +35cp
    expect(result.positionEvals[3]).toEqual({
      score: { cp: 20 },
      bestUci: 'b8c6',
      secondScore: { cp: 35 },
      secondUci: 'g8f6',
      pv: ['b8c6', 'f1b5'],
    });

    // Book moves graded 'book', blunder graded 'blunder'
    expect(result.reviews[0].grade).toBe('book');
    expect(result.reviews[1].grade).toBe('book');
    expect(result.reviews[2].grade).toBe('book');
    expect(result.reviews[3].grade).toBe('blunder');
    expect(result.reviews[3].bestSan).toBe('Nc6');

    // Enriched fields populated
    expect(result.phaseSummary.opening).not.toBeNull();
    expect(result.estimatedElo.white).toBeTypeOf('number');
    expect(result.estimatedElo.black).toBeTypeOf('number');
    expect(result.estimatedElo.overall).toBeTypeOf('number');
    expect(result.keyMoments).toContain(3);
    expect(result.drills).toHaveLength(1);
    expect(result.drills[0]).toMatchObject({
      bestUci: 'b8c6',
      bestSan: 'Nc6',
      playedSan: 'f6',
      grade: 'blunder',
      openingName: 'Custom Italian Test',
      sourceSessionName: 'Club Rapid',
    });
  });

  it('does not mark custom-FEN moves as opening book moves', async () => {
    FakeReviewWorker.reset();
    (globalThis as { Worker?: unknown }).Worker = FakeReviewWorker;

    const customFen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 40';
    FakeReviewWorker.customResponses = [
      ['info depth 10 multipv 1 score cp 150 pv e2e4', 'bestmove e2e4'],
      ['info depth 10 multipv 1 score cp -150 pv e8d7', 'bestmove e8d7'],
    ];

    const result = await analyzeFullGame(['e4'], customFen, 10);
    const goCommands = FakeReviewWorker.sentCommands.filter((c) => c.startsWith('go depth'));
    expect(goCommands).toEqual(['go depth 10', 'go depth 10']);
    expect(result.reviews[0].grade).toBe('best');
    expect(result.phaseSummary.endgame).not.toBeNull();
  });

  it('rejects promptly with AbortError when aborted during init or search', async () => {
    FakeReviewWorker.reset();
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
    FakeReviewWorker.reset();
    FakeReviewWorker.mode = 'error';
    (globalThis as { Worker?: unknown }).Worker = FakeReviewWorker;
    await expect(analyzeFullGame(['e4'], START_FEN, 6)).rejects.toThrow(/worker failed/i);
  });
});
