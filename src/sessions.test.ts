import { describe, expect, it } from 'vitest';
import {
  START_FEN,
  applyUciLineToFen,
  cpToPercent,
  createSession,
  exportAnnotatedPgn,
  isTrivialState,
  normalizeSession,
  normalizeSessions,
  parsePgnGames,
  uciLineToSan,
} from './sessions';

describe('sessions', () => {
  it('maps centipawns to a capped percentage', () => {
    expect(cpToPercent(0)).toBe(50);
    expect(cpToPercent(5000)).toBe(95);
    expect(cpToPercent(-5000)).toBe(5);
  });

  it('falls back to a fresh session for garbage input', () => {
    const [only] = normalizeSessions('nope', 1);
    expect(only.name).toBe('Game 1');
    expect(only.fen).toBe(START_FEN);
  });

  it('repairs a partly broken session and drops bad history entries', () => {
    const s = normalizeSession(
      { id: 'a', name: '  ', fen: '', orientation: 'x', undoStack: [{ fen: 'f', san: 'e4' }, 7], lastMove: { from: 'e2' } },
      2,
      99
    )!;
    expect(s).toMatchObject({ name: 'Game 3', fen: START_FEN, orientation: 'white', lastMove: null, updatedAt: 99 });
    expect(s.undoStack).toEqual([{ fen: 'f', san: 'e4' }]);
    expect(normalizeSession({ name: 'no id' }, 0)).toBeNull();
  });

  it('dedupes sessions by id', () => {
    const list = normalizeSessions([{ id: 'a', name: 'one' }, { id: 'a', name: 'two' }]);
    expect(list).toHaveLength(1);
  });

  it('detects the untouched default state', () => {
    const s = createSession('Game 1', { id: 'x' });
    expect(isTrivialState([s], 'x')).toBe(true);
    expect(isTrivialState([{ ...s, orientation: 'black' }], 'x')).toBe(false);
  });

  it('converts UCI lines to SAN and stops at an illegal move', () => {
    expect(uciLineToSan(START_FEN, ['e2e4', 'e7e5', 'a1a5'])).toEqual(['e4', 'e5']);
    expect(uciLineToSan('not-a-fen', ['e2e4'])).toEqual([]);
  });

  it('falls back to START_FEN when normalizing an invalid FEN string', () => {
    const s = normalizeSession({ id: 'bad-fen', fen: 'totally invalid fen' }, 0, 123)!;
    expect(s.fen).toBe(START_FEN);
  });

  it('generates distinct IDs for sessions created at the same timestamp', () => {
    const a = createSession('Game 1', {}, 1000);
    const b = createSession('Game 2', {}, 1000);
    expect(a.id).not.toBe(b.id);
  });
});

describe('parsePgnGames', () => {
  it('parses a single PGN game with headers and generates White vs Black title', () => {
    const pgn = `[Event "World Championship"]
[White "Carlsen, M"]
[Black "Nepomniachtchi, I"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0`;

    const games = parsePgnGames(pgn);
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({
      title: 'Carlsen, M vs Nepomniachtchi, I',
      startFen: START_FEN,
      moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'],
      lastMove: { from: 'a7', to: 'a6' },
      result: '1-0',
    });
    expect(games[0].headers.Event).toBe('World Championship');
  });

  it('parses multiple PGN games from a single text block', () => {
    const multiPgn = `[Event "Round 1"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0

[Event "Round 2"]
[White "Carol"]
[Black "Dave"]
[Result "1/2-1/2"]

1. d4 d5 2. c4 e6 1/2-1/2`;

    const games = parsePgnGames(multiPgn);
    expect(games).toHaveLength(2);
    expect(games[0].title).toBe('Alice vs Bob');
    expect(games[0].moves).toEqual(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#']);
    expect(games[1].title).toBe('Carol vs Dave');
    expect(games[1].moves).toEqual(['d4', 'd5', 'c4', 'e6']);
    expect(games[1].result).toBe('1/2-1/2');
  });

  it('supports custom starting FEN, comments, variations, and headerless movetext', () => {
    const customFen = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1';
    const customPgn = `[Event "Back Rank Study"]
[SetUp "1"]
[FEN "${customFen}"]

1. Re8# { Back rank mate! } 1-0`;

    const customGames = parsePgnGames(customPgn);
    expect(customGames).toHaveLength(1);
    expect(customGames[0].title).toBe('Back Rank Study');
    expect(customGames[0].startFen).toBe(customFen);
    expect(customGames[0].moves).toEqual(['Re8#']);
    expect(customGames[0].lastMove).toEqual({ from: 'e1', to: 'e8' });

    const headerless = parsePgnGames('1. e4 { best by test } e5 (1... c5) 2. Nf3 $1 Nc6');
    expect(headerless).toHaveLength(1);
    expect(headerless[0].title).toBe('Imported Game');
    expect(headerless[0].moves).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);

    expect(parsePgnGames('')).toEqual([]);
    expect(parsePgnGames('not valid chess moves at all')).toEqual([]);
  });
});

describe('applyUciLineToFen', () => {
  it('previews a UCI line up to the requested ply without mutating anything', () => {
    const pv = ['e2e4', 'e7e5', 'g1f3', 'b8c6'];
    const ply0 = applyUciLineToFen(START_FEN, pv, 0);
    expect(ply0).toEqual({ fen: START_FEN, sanList: [] });

    const ply2 = applyUciLineToFen(START_FEN, pv, 2);
    expect(ply2?.sanList).toEqual(['e4', 'e5']);
    expect(ply2?.lastMove).toEqual({ from: 'e7', to: 'e5' });

    const plyClamped = applyUciLineToFen(START_FEN, pv, 99);
    expect(plyClamped?.sanList).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(plyClamped?.lastMove).toEqual({ from: 'b8', to: 'c6' });
  });

  it('returns null for invalid FEN or illegal first move', () => {
    expect(applyUciLineToFen('bad fen', ['e2e4'], 1)).toBeNull();
    expect(applyUciLineToFen(START_FEN, ['e1e8'], 1)).toBeNull();
  });
});

describe('exportAnnotatedPgn', () => {
  it('exports PGN with NAG annotations and best-move comments', () => {
    const session = createSession(
      'My Annotated Game',
      {
        undoStack: [
          { fen: START_FEN, san: 'e4', review: { grade: 'book', lostPct: 0 } },
          { fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', san: 'e5', review: { grade: 'best', lostPct: 0 } },
          {
            fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
            san: 'Qh5',
            review: { grade: 'inaccuracy', lostPct: 8, bestSan: 'Nf3' },
          },
          {
            fen: 'rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2',
            san: 'Ke7',
            review: { grade: 'blunder', lostPct: 45, bestSan: 'Nc6', motifs: ['king_safety'] },
          },
        ],
        redoStack: [
          {
            fen: 'rnbq1bnr/ppppkppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQ - 2 3',
            san: 'Qxe5#',
            review: { grade: 'brilliant', lostPct: 0 },
          },
        ],
      },
      Date.UTC(2026, 11, 25)
    );

    const pgn = exportAnnotatedPgn(session);
    expect(pgn).toContain('[Event "My Annotated Game"]');
    expect(pgn).toContain('[Site "CarlZen"]');
    expect(pgn).toContain('[Date "2026.12.25"]');
    expect(pgn).toContain('[Result "1-0"]');
    expect(pgn).toContain('2. Qh5?! { Best: Nf3 }');
    expect(pgn).toContain('2... Ke7?? { Best: Nc6; king_safety }');
    expect(pgn).toContain('3. Qxe5#!! 1-0');
  });

  it('includes SetUp and FEN headers for custom starting positions', () => {
    const customFen = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1';
    const session = createSession('Endgame', {
      fen: customFen,
      undoStack: [{ fen: customFen, san: 'Re8#', review: { grade: 'great', lostPct: 0 } }],
    });
    const pgn = exportAnnotatedPgn(session, customFen);
    expect(pgn).toContain('[SetUp "1"]');
    expect(pgn).toContain(`[FEN "${customFen}"]`);
    expect(pgn).toContain('1. Re8#! 1-0');
  });
});
