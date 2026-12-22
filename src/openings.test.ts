import { describe, expect, it } from 'vitest';
import { identifyOpening } from './openings';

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
