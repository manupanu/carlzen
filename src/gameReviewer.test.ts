import { describe, expect, it } from 'vitest';
import { generateGamePositions, gradeGamePositions } from './gameReviewer';
import { START_FEN } from './sessions';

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
});
