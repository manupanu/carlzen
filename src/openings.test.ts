import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  OPENINGS_BY_MOVES,
  getBookDepth,
  getOpeningContinuations,
  identifyOpening,
} from './openings';

describe('identifyOpening', () => {
  it('identifies 1. e4 as King\'s Pawn Game', () => {
    const opening = identifyOpening(['e4']);
    expect(opening).toEqual({ eco: 'B00', name: "King's Pawn Game" });
  });

  it('identifies Najdorf Variation on deep sequence', () => {
    const moves = ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'];
    const opening = identifyOpening(moves);
    expect(opening).toEqual({ eco: 'B90', name: 'Sicilian Defense: Najdorf Variation' });
  });

  it('identifies the longest matched prefix even if novel moves follow', () => {
    const moves = ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'h3', 'e5', 'Nf3'];
    const opening = identifyOpening(moves);
    expect(opening).toEqual({ eco: 'B90', name: 'Sicilian Defense: Najdorf Variation' });
  });

  it('identifies Ruy Lopez Berlin Defense', () => {
    const moves = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'];
    const opening = identifyOpening(moves);
    expect(opening).toEqual({ eco: 'C65', name: 'Ruy Lopez: Berlin Defense' });
  });

  it('identifies London System', () => {
    const moves = ['d4', 'd5', 'Bf4'];
    const opening = identifyOpening(moves);
    expect(opening).toEqual({ eco: 'D00', name: 'London System' });
  });

  it('identifies Queen\'s Gambit Declined', () => {
    const moves = ['d4', 'd5', 'c4', 'e6'];
    const opening = identifyOpening(moves);
    expect(opening).toEqual({ eco: 'D30', name: "Queen's Gambit Declined" });
  });

  it('falls back to FEN matching when moves array is empty', () => {
    const fen = 'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const opening = identifyOpening([], fen);
    expect(opening).toEqual({ eco: 'B10', name: 'Caro-Kann Defense' });
  });

  it('prefers FEN matching over a shallow move prefix on transposition', () => {
    const fen = 'rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq - 0 3';
    expect(identifyOpening(['c4', 'd5', 'd4', 'e6'], fen)).toEqual({
      eco: 'D30',
      name: "Queen's Gambit Declined",
    });
  });

  it('returns null for starting position without moves or unrecognized position', () => {
    expect(identifyOpening([])).toBeNull();
    expect(identifyOpening(['a4', 'h5', 'h4', 'a5'])).toBeNull();
  });
});

describe('OPENINGS_BY_MOVES integrity', () => {
  it('ensures every single opening move sequence is 100% legal in chess.js', () => {
    for (const [sequence, opening] of Object.entries(OPENINGS_BY_MOVES)) {
      const chess = new Chess();
      const moves = sequence.split(' ');
      for (const san of moves) {
        const result = chess.move(san);
        expect(result, `Illegal move "${san}" in "${sequence}" (${opening.name})`).toBeTruthy();
      }
    }
  });
});

describe('getBookDepth & getOpeningContinuations', () => {
  it('measures exact book depth including intermediate prefixes of deeper lines', () => {
    expect(getBookDepth([])).toBe(0);
    expect(getBookDepth(['a4', 'h5'])).toBe(0);
    expect(getBookDepth(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'h3'])).toBe(6);
    expect(
      getBookDepth(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3', 'e5'])
    ).toBe(12);
  });

  it('lists known book continuations for starting and deeper prefixes', () => {
    const firstMoves = getOpeningContinuations([]);
    expect(firstMoves.some((c) => c.san === 'e4' && c.eco === 'B00')).toBe(true);
    expect(firstMoves.some((c) => c.san === 'd4' && c.eco === 'A40')).toBe(true);

    const afterItalian = getOpeningContinuations(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
    const sans = afterItalian.map((c) => c.san);
    expect(sans).toContain('Bc5');
    expect(sans).toContain('Nf6');
    expect(sans).toContain('Be7');

    // Intermediate move on a deeper line
    const afterSicilianD6 = getOpeningContinuations(['e4', 'c5', 'Nf3', 'd6']);
    expect(afterSicilianD6.some((c) => c.san === 'd4')).toBe(true);
    expect(afterSicilianD6.some((c) => c.san === 'Bb5+')).toBe(true);

    // Out-of-book position returns empty
    expect(getOpeningContinuations(['a4', 'h5'])).toEqual([]);
  });
});
