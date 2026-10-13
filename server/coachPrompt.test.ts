import { describe, expect, it } from 'vitest';
import { formatCoachRequest } from './coachPrompt';

describe('formatCoachRequest', () => {
  it('includes the basics and skips missing fields', () => {
    const text = formatCoachRequest({ fen: 'F', move: 'e4' });
    expect(text).toBe('Position FEN: F\nBest move (SAN): e4');
  });

  it('ignores values of the wrong type and caps list sizes', () => {
    const text = formatCoachRequest({
      fen: 'F',
      move: 'e4',
      scoreCp: 'big',
      recentMoves: Array.from({ length: 20 }, (_, i) => `m${i}`),
      topLines: [1, null, { cp: 30, san: ['e4', 'e5'], uci: ['e2e4'] }, {}, {}, {}],
    });
    expect(text).not.toContain('centipawn');
    expect(text).toContain('m19');
    expect(text).not.toContain('m11 ');
    expect(text.match(/^#\d/gm)).toHaveLength(3);
    expect(text).toContain('cp 30; SAN: e4 e5; UCI: e2e4');
  });

  it('adds derived facts for a valid position', () => {
    const text = formatCoachRequest({
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      move: 'Nf3',
      scoreCp: 30,
      topLines: [
        { rank: 1, cp: 30, san: ['Nf3', 'Nc6', 'Bb5'], uci: ['g1f3'] },
        { rank: 2, cp: -80, san: ['h3'], uci: ['h2h3'] },
      ],
    });
    expect(text).toContain('White is to move.');
    expect(text).toContain('moves the knight from g1 to f3');
    expect(text).toContain('newly attacks: pawn on e5');
    expect(text).toContain("opponent's best reply is Nc6");
    expect(text).toContain('clearly worse');
  });

  it('flips the evaluation for Black to move and spots mates', () => {
    const text = formatCoachRequest({
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
      move: 'Qh4#',
      scoreMate: -1,
    });
    expect(text).toContain('delivers checkmate');
    expect(text).toContain('mate in 1 for the side to move');
  });

  it('does not throw on an invalid FEN or an illegal move', () => {
    expect(() => formatCoachRequest({ fen: 'nonsense', move: 'e4' })).not.toThrow();
    const text = formatCoachRequest({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', move: 'Qh5' });
    expect(text).toContain('White is to move.');
  });
});
