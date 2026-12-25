import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  analyzePositionInsights,
  classifyMoveGrade,
  detectGamePhase,
  estimatePerformanceElo,
  findKeyMoments,
  isMaterialSacrifice,
  summarizePhaseAccuracy,
} from './chessInsights';
import type { MoveReview, WhiteScore } from './live/review';

describe('detectGamePhase', () => {
  it('identifies the starting position and early moves as opening', () => {
    const c = new Chess();
    expect(detectGamePhase(c.fen(), 0)).toBe('opening');
    c.move('e4');
    c.move('e5');
    c.move('Nf3');
    c.move('Nc6');
    expect(detectGamePhase(c.fen(), 4)).toBe('opening');
  });

  it('identifies developed mid-game positions as middlegame', () => {
    const midFen = 'r2q1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P1b1/2NP1N2/PPP2PPP/R2Q1RK1 w - - 0 12';
    expect(detectGamePhase(midFen, 22)).toBe('middlegame');
    // Custom puzzle FEN with move counter 1 and all minors developed should also be middlegame
    const puzzleFen = 'r2q1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P1b1/2NP1N2/PPP2PPP/R2Q1RK1 w - - 0 1';
    expect(detectGamePhase(puzzleFen)).toBe('middlegame');
  });

  it('identifies reduced-material positions as endgame regardless of move number', () => {
    expect(detectGamePhase('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1')).toBe('endgame');
    expect(detectGamePhase('6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1', 2)).toBe('endgame');
    expect(detectGamePhase('4k3/4q3/8/8/8/8/4Q3/4K3 w - - 0 35')).toBe('endgame');
  });

  it('handles invalid FEN gracefully without throwing', () => {
    expect(detectGamePhase('not a fen')).toBe('middlegame');
    expect(detectGamePhase('not a fen', 4)).toBe('opening');
  });
});

describe('analyzePositionInsights', () => {
  it('detects mate_threat on immediate checkmate and opponent mate threats', () => {
    const scholarsMate = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const insights = analyzePositionInsights(scholarsMate, 'h5f7');
    const mate = insights.motifs.find((m) => m.id === 'mate_threat');
    expect(mate).toBeDefined();
    expect(mate?.category).toBe('threat');
    expect(mate?.squares).toEqual(['h5', 'f7', 'e8']);

    // Opponent threatens Qxf2#
    const oppThreat = 'rnb1k1nr/pppp1ppp/8/2b1p3/4P2q/2N5/PPPP1PPP/R1BQKBNR w KQkq - 4 4';
    const oppInsights = analyzePositionInsights(oppThreat);
    expect(oppInsights.motifs.some((m) => m.id === 'mate_threat')).toBe(true);
  });

  it('detects back_rank weakness and back-rank strike', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1';
    const insights = analyzePositionInsights(fen, 'e1e8');
    const br = insights.motifs.find((m) => m.id === 'back_rank');
    expect(br).toBeDefined();
    expect(br?.squares).toContain('e8');
    expect(br?.squares).toContain('g8');
  });

  it('detects fork via bestMoveUci and active fork on the board', () => {
    const beforeFork = 'r1b1kb1r/ppp2ppp/2np1q2/1N2p3/2B1P3/8/PPPP1PPP/R1BQK2R w KQkq - 0 7';
    const insights = analyzePositionInsights(beforeFork, 'b5c7');
    const fork = insights.motifs.find((m) => m.id === 'fork');
    expect(fork).toBeDefined();
    expect(fork?.squares).toContain('c7');
    expect(fork?.squares).toContain('e8');
    expect(fork?.squares).toContain('a8');

    // Active fork already on the board
    const activeFork = 'r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1';
    const activeInsights = analyzePositionInsights(activeFork);
    expect(activeInsights.motifs.some((m) => m.id === 'fork')).toBe(true);
  });

  it('detects absolute and relative pins', () => {
    const fen = '4k3/8/4q3/8/8/8/8/4R1K1 w - - 0 1';
    const insights = analyzePositionInsights(fen);
    const pin = insights.motifs.find((m) => m.id === 'pin');
    expect(pin).toBeDefined();
    expect(pin?.squares).toEqual(['e1', 'e6', 'e8']);
  });

  it('detects skewers on the board and via bestMoveUci', () => {
    const fen = '4k2q/8/8/8/8/8/8/R3K3 w - - 0 1';
    const insights = analyzePositionInsights(fen, 'a1a8');
    const skewer = insights.motifs.find((m) => m.id === 'skewer');
    expect(skewer).toBeDefined();
    expect(skewer?.squares).toEqual(['a8', 'e8', 'h8']);
  });

  it('detects discovered attacks when bestMoveUci uncovers a slider', () => {
    const fen = '3q2k1/ppp2ppp/5r2/8/8/3B4/PPP2PPP/3Q2K1 w - - 0 1';
    const insights = analyzePositionInsights(fen, 'd3h7');
    const disc = insights.motifs.find((m) => m.id === 'discovered_attack');
    expect(disc).toBeDefined();
    expect(disc?.squares).toEqual(['d1', 'd3', 'h7', 'd8']);
  });

  it('does not falsely report discovered_attack when the piece moves along the same ray', () => {
    const fen = '4k3/8/8/8/4R3/8/8/4Q1K1 w - - 0 1';
    const retreatInsights = analyzePositionInsights(fen, 'e4e2');
    expect(retreatInsights.motifs.some((m) => m.id === 'discovered_attack')).toBe(false);

    const advanceInsights = analyzePositionInsights(fen, 'e4e6');
    expect(advanceInsights.motifs.some((m) => m.id === 'discovered_attack')).toBe(false);
  });

  it('detects tactical sacrifices via bestMoveUci', () => {
    const fen = '5r1k/6pp/7N/3Q4/8/8/5PPP/6K1 w - - 0 1';
    const insights = analyzePositionInsights(fen, 'd5g8');
    const sac = insights.motifs.find((m) => m.id === 'sacrifice');
    expect(sac).toBeDefined();
    expect(sac?.squares).toEqual(['d5', 'g8']);
  });

  it('detects hanging pieces and lists them in hangingPieces', () => {
    const fen = '4k3/8/8/4n3/8/8/8/4R1K1 w - - 0 1';
    const insights = analyzePositionInsights(fen);
    expect(insights.hangingPieces.some((h) => h.includes('Black Knight on e5'))).toBe(true);
    const hanging = insights.motifs.find((m) => m.id === 'hanging_piece');
    expect(hanging).toBeDefined();
    expect(hanging?.squares).toContain('e5');
  });

  it('detects passed pawns, isolated pawns, doubled pawns, open files, outposts, bishop pair, and king safety', () => {
    // Passed pawn + isolated pawn + open d-file + bishop pair + outpost
    const fen = '4k3/p7/8/3N4/2P1P3/8/P7/2BRB1K1 w - - 0 25';
    const insights = analyzePositionInsights(fen);
    const ids = insights.motifs.map((m) => m.id);
    expect(ids).toContain('outpost');
    expect(ids).toContain('passed_pawn');
    expect(ids).toContain('open_file');
    expect(ids).toContain('bishop_pair');
    expect(insights.motifs.length).toBeLessThanOrEqual(6);

    // Doubled & isolated pawns
    const pawnFen = '4k3/8/8/8/3P4/3P4/8/4K3 w - - 0 30';
    const pawnInsights = analyzePositionInsights(pawnFen);
    expect(pawnInsights.motifs.some((m) => m.id === 'doubled_pawn')).toBe(true);
    expect(pawnInsights.motifs.some((m) => m.id === 'isolated_pawn')).toBe(true);

    // Exposed castled king in middlegame
    const exposedKingFen = 'r2q1rk1/ppp2ppp/2n5/8/8/8/PPP5/R2Q1RK1 w - - 0 15';
    const kingInsights = analyzePositionInsights(exposedKingFen);
    expect(kingInsights.motifs.some((m) => m.id === 'king_safety')).toBe(true);
  });

  it('caps motifs at 6 and handles invalid FEN safely', () => {
    const bad = analyzePositionInsights('invalid-fen', 'e2e4');
    expect(bad).toEqual({
      phase: 'middlegame',
      motifs: [],
      positionalSummary: [],
      hangingPieces: [],
    });
  });
});

describe('isMaterialSacrifice & classifyMoveGrade', () => {
  it('classifies book moves when in book and eval loss is small', () => {
    const c = new Chess();
    const prevFen = c.fen();
    c.move('e4');
    const afterFen = c.fen();

    expect(
      classifyMoveGrade({
        prevFen,
        afterFen,
        playedUci: 'e2e4',
        bestUci: 'd2d4',
        beforeScore: { cp: 20 },
        afterScore: { cp: 10 },
        isBookMove: true,
      })
    ).toBe('book');
  });

  it('classifies brilliant move for winning unique sacrifice', () => {
    // Classic Queen sacrifice Qg8+ (smothered mate) with beforeScore < 0.92 win share
    const prevFen = '5r1k/6pp/7N/3Q4/8/8/5PPP/6K1 w - - 0 1';
    const c = new Chess(prevFen);
    c.move('d5g8');
    const afterFen = c.fen();

    expect(isMaterialSacrifice(prevFen, afterFen, 'd5g8')).toBe(true);

    expect(
      classifyMoveGrade({
        prevFen,
        afterFen,
        playedUci: 'd5g8',
        bestUci: 'd5g8',
        beforeScore: { cp: 450 },
        afterScore: { cp: 450 },
        secondBestScore: { cp: 50 },
      })
    ).toBe('brilliant');
  });

  it('does not classify an equal trade as a sacrifice', () => {
    const prevFen = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3';
    const c = new Chess(prevFen);
    c.move('b5c6');
    expect(isMaterialSacrifice(prevFen, c.fen(), 'b5c6')).toBe(false);
  });

  it('classifies great move when MultiPV gap >= 150cp or only saving move', () => {
    const c = new Chess();
    const prevFen = c.fen();
    c.move('e4');
    const afterFen = c.fen();

    expect(
      classifyMoveGrade({
        prevFen,
        afterFen,
        playedUci: 'e2e4',
        bestUci: 'e2e4',
        beforeScore: { cp: 200 },
        afterScore: { cp: 200 },
        secondBestScore: { cp: 0 },
      })
    ).toBe('great');

    // Only saving move (holding draw while 2nd best loses)
    expect(
      classifyMoveGrade({
        prevFen,
        afterFen,
        playedUci: 'e2e4',
        bestUci: 'e2e4',
        beforeScore: { cp: 0 },
        afterScore: { cp: 0 },
        secondBestScore: { cp: -260 },
      })
    ).toBe('great');
  });

  it('classifies missed_win when throwing away a winning advantage', () => {
    const c = new Chess();
    const prevFen = c.fen();
    c.move('a3');
    const afterFen = c.fen();

    expect(
      classifyMoveGrade({
        prevFen,
        afterFen,
        playedUci: 'a2a3',
        bestUci: 'e2e4',
        beforeScore: { cp: 350 },
        afterScore: { cp: 20 },
      })
    ).toBe('missed_win');

    // Works for Black too
    const blackPrev = afterFen;
    c.move('a6');
    expect(
      classifyMoveGrade({
        prevFen: blackPrev,
        afterFen: c.fen(),
        playedUci: 'a7a6',
        bestUci: 'e7e5',
        beforeScore: { cp: -350 },
        afterScore: { cp: -10 },
      })
    ).toBe('missed_win');
  });

  it('falls back to standard 5-tier grades otherwise', () => {
    const c = new Chess();
    const prevFen = c.fen();
    c.move('f3');
    const afterFen = c.fen();

    expect(
      classifyMoveGrade({
        prevFen,
        afterFen,
        playedUci: 'f2f3',
        bestUci: 'e2e4',
        beforeScore: { cp: 20 },
        afterScore: { cp: -250 },
      })
    ).toBe('blunder');
  });
});

describe('summarizePhaseAccuracy, estimatePerformanceElo & findKeyMoments', () => {
  it('splits review accuracy across opening, middlegame, and endgame', () => {
    const openingFen = new Chess().fen();
    const midFen = 'r2q1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P1b1/2NP1N2/PPP2PPP/R2Q1RK1 w - - 0 12';
    const endFen = '4k3/8/8/8/8/8/4R3/4K3 w - - 0 40';

    const positions = [openingFen, midFen, endFen];
    const reviews: MoveReview[] = [
      { grade: 'book', lostPct: 0 },
      { grade: 'mistake', lostPct: 15 },
      { grade: 'best', lostPct: 0 },
    ];

    const summary = summarizePhaseAccuracy(positions, reviews);
    expect(summary.opening?.accuracy).toBe(100);
    expect(summary.middlegame?.accuracy).toBe(85);
    expect(summary.endgame?.accuracy).toBe(100);
  });

  it('maps accuracy monotonically into clamped Elo 400..2800', () => {
    expect(estimatePerformanceElo(-10)).toBe(400);
    expect(estimatePerformanceElo(0)).toBe(400);
    expect(estimatePerformanceElo(100)).toBe(2800);
    expect(estimatePerformanceElo(120)).toBe(2800);
    expect(estimatePerformanceElo(90)).toBeGreaterThan(estimatePerformanceElo(70));
    expect(estimatePerformanceElo(70)).toBeGreaterThan(estimatePerformanceElo(50));
    expect(estimatePerformanceElo(Number.NaN)).toBeGreaterThanOrEqual(400);
  });

  it('identifies turning points from both grades and eval swings', () => {
    const reviews: (MoveReview | undefined)[] = [
      { grade: 'book', lostPct: 0 },
      { grade: 'brilliant', lostPct: 0 },
      { grade: 'good', lostPct: 2 },
      { grade: 'blunder', lostPct: 35 },
      { grade: 'missed_win', lostPct: 22 },
      { grade: 'great', lostPct: 0 },
      undefined,
    ];
    const evals: WhiteScore[] = [
      { cp: 0 },
      { cp: 20 },
      { cp: 30 },
      { cp: 30 },
      { cp: -200 },
      { cp: 0 },
      { cp: 0 },
      { cp: 300 }, // swing at index 6
    ];

    expect(findKeyMoments(reviews, evals)).toEqual([1, 3, 4, 5, 6]);
  });
});
