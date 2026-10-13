import { describe, expect, it } from 'vitest';
import { getMaterialBalance } from './material';
import { START_FEN } from './sessions';

describe('getMaterialBalance', () => {
  it('reports equal material with zero captures at game start', () => {
    const balance = getMaterialBalance(START_FEN);
    expect(balance.diff).toBe(0);
    expect(balance.white.points).toBe(39);
    expect(balance.black.points).toBe(39);
    expect(balance.white.captured).toEqual([]);
    expect(balance.black.captured).toEqual([]);
  });

  it('correctly tracks captured pieces and positive diff when White is up a piece', () => {
    // White took Black queen: Black has no queen, White has 1 queen
    const fen = 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const balance = getMaterialBalance(fen);
    expect(balance.diff).toBe(9);
    expect(balance.white.captured).toEqual(['q']);
    expect(balance.black.captured).toEqual([]);
  });

  it('correctly tracks captured pieces and negative diff when Black is up a rook', () => {
    // Black took White a1 rook
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NBQKBNR w Kkq - 0 1';
    const balance = getMaterialBalance(fen);
    expect(balance.diff).toBe(-5);
    expect(balance.white.captured).toEqual([]);
    expect(balance.black.captured).toEqual(['r']);
  });

  it('handles multiple captures and unequal pieces', () => {
    // White took Black pawn + knight; Black took White bishop
    // Black missing p and n; White missing b
    const fen = 'rnbqkb1r/pppp1ppp/8/8/8/8/PPPPPPPP/RN1QKBNR w KQkq - 0 1';
    const balance = getMaterialBalance(fen);
    // White lost B (3). White has 36 points.
    // Black lost P (1) + N (3). Black has 35 points.
    expect(balance.white.captured).toEqual(['n', 'p']);
    expect(balance.black.captured).toEqual(['b']);
    expect(balance.diff).toBe(1);
  });
});
