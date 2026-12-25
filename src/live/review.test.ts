import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  GRADE_TEXT,
  describeReview,
  grade,
  gradeSymbol,
  movePlayed,
  sanitizeReview,
  summarizeGameReviews,
  summarizeReviews,
  whiteShare,
  winShareLost,
  type Grade,
} from './review';

describe('movePlayed', () => {
  it('finds the move between two positions', () => {
    const c = new Chess();
    const before = c.fen();
    c.move('e4');
    expect(movePlayed(before, c.fen())).toEqual({ san: 'e4', uci: 'e2e4' });
  });

  it('knows promotions', () => {
    const c = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    const before = c.fen();
    c.move('a8=Q+');
    expect(movePlayed(before, c.fen())?.uci).toBe('a7a8q');
  });

  it('returns null when more than one move apart', () => {
    const c = new Chess();
    const before = c.fen();
    c.move('e4');
    c.move('e5');
    expect(movePlayed(before, c.fen())).toBeNull();
  });
});

describe('whiteShare', () => {
  it('is even at zero and tilts with the evaluation', () => {
    expect(whiteShare({ cp: 0 })).toBeCloseTo(0.5, 5);
    expect(whiteShare({ cp: 300 })).toBeGreaterThan(0.75);
    expect(whiteShare({ cp: -300 })).toBeLessThan(0.25);
  });

  it('treats a mate as certain', () => {
    expect(whiteShare({ mate: 3 })).toBe(1);
    expect(whiteShare({ mate: -2 })).toBe(0);
  });
});

describe('winShareLost', () => {
  const whiteToMove = new Chess().fen();
  const blackToMove = (() => {
    const c = new Chess();
    c.move('e4');
    return c.fen();
  })();

  it('is zero when the evaluation holds', () => {
    expect(winShareLost(whiteToMove, { cp: 30 }, { cp: 30 })).toBeCloseTo(0, 5);
  });

  it('measures what White gave away', () => {
    expect(winShareLost(whiteToMove, { cp: 200 }, { cp: -100 })).toBeGreaterThan(0.2);
  });

  it('measures what Black gave away', () => {
    expect(winShareLost(blackToMove, { cp: -150 }, { cp: 150 })).toBeGreaterThan(0.2);
  });

  it('is never negative', () => {
    expect(winShareLost(whiteToMove, { cp: 0 }, { cp: 300 })).toBe(0);
  });

  it('counts walking into a mate as the worst loss', () => {
    expect(winShareLost(whiteToMove, { cp: 50 }, { mate: -2 })).toBeGreaterThan(0.5);
  });
});

describe('grade', () => {
  it('maps losses to labels', () => {
    expect(grade(0.001, false)).toBe('best');
    expect(grade(0.03, false)).toBe('good');
    expect(grade(0.07, false)).toBe('inaccuracy');
    expect(grade(0.15, false)).toBe('mistake');
    expect(grade(0.4, false)).toBe('blunder');
    expect(grade(0.4, true)).toBe('best');
  });
});

describe('sanitizeReview', () => {
  it('keeps a well-formed review', () => {
    expect(sanitizeReview({ grade: 'mistake', lostPct: 14.6, bestSan: 'Nc3' })).toEqual({
      grade: 'mistake',
      lostPct: 15,
      bestSan: 'Nc3',
    });
  });

  it('drops anything that is not a review', () => {
    expect(sanitizeReview(null)).toBeUndefined();
    expect(sanitizeReview('mistake')).toBeUndefined();
    expect(sanitizeReview({ grade: 'awful', lostPct: 3 })).toBeUndefined();
  });

  it('clamps numbers and ignores a silly best move', () => {
    expect(sanitizeReview({ grade: 'blunder', lostPct: 900, bestSan: 'x'.repeat(40) })).toEqual({
      grade: 'blunder',
      lostPct: 100,
    });
    expect(sanitizeReview({ grade: 'good', lostPct: Number.NaN })).toEqual({ grade: 'good', lostPct: 0 });
    expect(sanitizeReview({ grade: 'mistake', lostPct: 12, bestSan: '   ' })).toEqual({
      grade: 'mistake',
      lostPct: 12,
    });
    expect(sanitizeReview({ grade: 'mistake', lostPct: 12, bestSan: ' Nc3 ' })).toEqual({
      grade: 'mistake',
      lostPct: 12,
      bestSan: 'Nc3',
    });
  });
});

describe('describeReview', () => {
  it('names the grade, and for bad moves the loss and the better move', () => {
    expect(describeReview('Nf3', { grade: 'best', lostPct: 0 })).toBe('Best: Nf3');
    expect(describeReview('h4', { grade: 'blunder', lostPct: 31, bestSan: 'e4' })).toBe(
      'Blunder: h4 (−31% win chance), best was e4',
    );
  });
});

describe('gradeSymbol', () => {
  it('uses the usual annotations', () => {
    expect(gradeSymbol('inaccuracy')).toBe('?!');
    expect(gradeSymbol('mistake')).toBe('?');
    expect(gradeSymbol('blunder')).toBe('??');
    expect(gradeSymbol('best')).toBe('');
  });
});

describe('summarizeReviews', () => {
  it('returns null without reviews', () => {
    expect(summarizeReviews([undefined, undefined])).toBeNull();
  });

  it('counts grades and averages the lost win chance', () => {
    const s = summarizeReviews([
      { grade: 'best', lostPct: 0 },
      undefined,
      { grade: 'blunder', lostPct: 30 },
      { grade: 'good', lostPct: 3 },
    ])!;
    expect(s.moves).toBe(3);
    expect(s.counts).toMatchObject({ best: 1, good: 1, blunder: 1, mistake: 0 });
    expect(s.accuracy).toBe(89);
  });
  it('clamps accuracy to 0..100 for out-of-range inputs', () => {
    expect(summarizeReviews([{ grade: 'blunder', lostPct: 150 }])?.accuracy).toBe(0);
    expect(summarizeReviews([{ grade: 'best', lostPct: -20 }])?.accuracy).toBe(100);
  });
});

describe('summarizeGameReviews', () => {
  it('splits accuracy and counts between White and Black moves', () => {
    const reviews = [
      { grade: 'best' as const, lostPct: 0 },
      { grade: 'blunder' as const, lostPct: 30 },
      { grade: 'good' as const, lostPct: 4 },
      { grade: 'mistake' as const, lostPct: 16 },
    ];
    const s = summarizeGameReviews(reviews);
    expect(s.white?.accuracy).toBe(98);
    expect(s.white?.counts.best).toBe(1);
    expect(s.white?.counts.good).toBe(1);

    expect(s.black?.accuracy).toBe(77);
    expect(s.black?.counts.blunder).toBe(1);
    expect(s.black?.counts.mistake).toBe(1);

    expect(s.overall?.accuracy).toBe(88);
  });
});

describe('9-tier grading extensions', () => {
  const allGrades: Grade[] = [
    'book',
    'brilliant',
    'great',
    'best',
    'good',
    'inaccuracy',
    'mistake',
    'blunder',
    'missed_win',
  ];

  it('defines labels and symbols for all 9 grades', () => {
    for (const g of allGrades) {
      expect(GRADE_TEXT[g]).toBeTruthy();
    }
    expect(GRADE_TEXT.book).toBe('Book');
    expect(GRADE_TEXT.brilliant).toBe('Brilliant');
    expect(GRADE_TEXT.great).toBe('Great');
    expect(GRADE_TEXT.missed_win).toBe('Missed Win');

    expect(gradeSymbol('brilliant')).toBe('!!');
    expect(gradeSymbol('great')).toBe('!');
    expect(gradeSymbol('missed_win')).toBe('✕');
    expect(gradeSymbol('book')).toBe('');
    expect(gradeSymbol('best')).toBe('');
    expect(gradeSymbol('good')).toBe('');
    expect(gradeSymbol('inaccuracy')).toBe('?!');
    expect(gradeSymbol('mistake')).toBe('?');
    expect(gradeSymbol('blunder')).toBe('??');
  });

  it('sanitizes all 9 grades and optional motifs while omitting empty motifs for v1 compatibility', () => {
    for (const g of allGrades) {
      expect(sanitizeReview({ grade: g, lostPct: 5 })).toEqual({ grade: g, lostPct: 5 });
    }

    expect(
      sanitizeReview({
        grade: 'brilliant',
        lostPct: 0,
        motifs: [' sacrifice ', 'fork', 'fork', '', 'x'.repeat(25), 'pin', 'skewer', 'extra'],
      })
    ).toEqual({
      grade: 'brilliant',
      lostPct: 0,
      motifs: ['sacrifice', 'fork', 'pin', 'skewer'],
    });

    // Empty or invalid motifs omitted from returned object
    const noMotifs = sanitizeReview({ grade: 'book', lostPct: 0, motifs: ['', 'x'.repeat(30), 123] });
    expect(noMotifs).toEqual({ grade: 'book', lostPct: 0 });
    expect('motifs' in noMotifs!).toBe(false);
  });

  it('describes new grades and summarizes counts across all 9 tiers', () => {
    expect(describeReview('Qg8+', { grade: 'brilliant', lostPct: 0 })).toBe('Brilliant: Qg8+');
    expect(describeReview('e4', { grade: 'book', lostPct: 0 })).toBe('Book: e4');
    expect(describeReview('Kd1', { grade: 'great', lostPct: 0 })).toBe('Great: Kd1');
    expect(describeReview('Qf3', { grade: 'missed_win', lostPct: 24, bestSan: 'Qxh7#' })).toBe(
      'Missed Win: Qf3 (−24% win chance), best was Qxh7#'
    );

    const summary = summarizeReviews([
      { grade: 'book', lostPct: 0 },
      { grade: 'brilliant', lostPct: 0 },
      { grade: 'great', lostPct: 0 },
      { grade: 'missed_win', lostPct: 20 },
    ])!;
    expect(summary.counts).toEqual({
      book: 1,
      brilliant: 1,
      great: 1,
      best: 0,
      good: 0,
      inaccuracy: 0,
      mistake: 0,
      blunder: 0,
      missed_win: 1,
    });
    expect(summary.accuracy).toBe(95);
  });
});



