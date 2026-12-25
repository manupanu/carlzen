import { Chess } from 'chess.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DRILLS_STORAGE_KEY,
  MAX_DRILLS,
  STARTER_DRILLS,
  extractDrillsFromGame,
  getDrillHint,
  getDueDrills,
  getWeakestMotifs,
  loadDrills,
  mergeDrills,
  recordDrillAttempt,
  sanitizeDrill,
  saveDrills,
  type DrillItem,
} from './drills';
import type { MoveReview } from './live/review';

describe('STARTER_DRILLS verification', () => {
  it('provides 6-8 rich starter drills where every FEN and bestUci is 100% legal in chess.js', () => {
    expect(STARTER_DRILLS.length).toBeGreaterThanOrEqual(6);
    expect(STARTER_DRILLS.length).toBeLessThanOrEqual(8);

    const coveredMotifs = new Set<string>();
    for (const drill of STARTER_DRILLS) {
      const chess = new Chess(drill.fen);
      const played = chess.move(drill.bestUci);
      expect(played).toBeTruthy();
      expect(played.san).toBe(drill.bestSan);
      expect(`${played.from}${played.to}${played.promotion ?? ''}`).toBe(drill.bestUci);
      expect(drill.motifs.length).toBeGreaterThan(0);
      for (const m of drill.motifs) coveredMotifs.add(m);
    }

    expect(coveredMotifs.has('fork')).toBe(true);
    expect(coveredMotifs.has('back_rank')).toBe(true);
    expect(coveredMotifs.has('pin')).toBe(true);
    expect(coveredMotifs.has('skewer')).toBe(true);
    expect(coveredMotifs.has('discovered_attack')).toBe(true);
    expect(coveredMotifs.has('sacrifice')).toBe(true);

    // Ensure starter-pin-1 does not let Black castle out of the pin
    const pinDrill = STARTER_DRILLS.find((d) => d.id === 'starter-pin-1')!;
    const afterPin = new Chess(pinDrill.fen);
    afterPin.move(pinDrill.bestUci);
    expect(afterPin.moves()).not.toContain('O-O');
    expect(afterPin.moves()).not.toContain('O-O-O');
  });
});

describe('extractDrillsFromGame', () => {
  it('extracts blunder, mistake, missed_win, and major inaccuracy drills with motifs and metadata', () => {
    const startFen = 'r1b1kb1r/ppp2ppp/2np1q2/1N2p3/2B1P3/8/PPPP1PPP/R1BQK2R w KQkq - 0 7';
    const c = new Chess(startFen);
    const positions = [startFen];
    c.move('a3');
    positions.push(c.fen());
    c.move('a6');
    positions.push(c.fen());

    const moves = ['a3', 'a6'];
    const evals = [
      { score: { cp: 400 }, bestUci: 'b5c7' },
      { score: { cp: 0 }, bestUci: 'f6g6' },
      { score: { cp: 10 } },
    ];
    const reviews: MoveReview[] = [
      { grade: 'missed_win', lostPct: 30, bestSan: 'Nxc7+' },
      { grade: 'good', lostPct: 2 },
    ];

    const drills = extractDrillsFromGame(positions, moves, evals, reviews, {
      openingName: 'Italian Game',
      sourceSessionName: 'Club Game',
      now: 1_000_000,
    });

    expect(drills).toHaveLength(1);
    expect(drills[0]).toMatchObject({
      fen: startFen,
      bestUci: 'b5c7',
      bestSan: 'Nxc7+',
      playedSan: 'a3',
      grade: 'missed_win',
      openingName: 'Italian Game',
      sourceSessionName: 'Club Game',
      createdAt: 1_000_000,
      nextReviewAt: 1_000_000,
      intervalDays: 0,
      ease: 2.5,
      reps: 0,
      lapses: 0,
    });
    expect(drills[0].motifs).toContain('fork');
  });

  it('skips minor inaccuracies (< 8%) and best/book/good moves', () => {
    const startFen = new Chess().fen();
    const c = new Chess(startFen);
    c.move('a3');
    const drills = extractDrillsFromGame(
      [startFen, c.fen()],
      ['a3'],
      [{ score: { cp: 20 }, bestUci: 'e2e4' }, { score: { cp: -10 } }],
      [{ grade: 'inaccuracy', lostPct: 6, bestSan: 'e4' }]
    );
    expect(drills).toHaveLength(0);
  });
});

describe('SM-2 spaced repetition & drill helpers', () => {
  const baseDrill: DrillItem = { ...STARTER_DRILLS[0], createdAt: 1000, nextReviewAt: 1000 };

  it('advances intervals and ease on solved attempts and resets reps on failure', () => {
    const t0 = 10_000_000;
    const d1 = recordDrillAttempt(baseDrill, true, t0);
    expect(d1.reps).toBe(1);
    expect(d1.intervalDays).toBe(1);
    expect(d1.ease).toBe(2.6);
    expect(d1.lastResult).toBe('solved');
    expect(d1.nextReviewAt).toBeGreaterThan(t0);

    const d2 = recordDrillAttempt(d1, true, d1.nextReviewAt);
    expect(d2.reps).toBe(2);
    expect(d2.intervalDays).toBe(3);

    const d3 = recordDrillAttempt(d2, true, d2.nextReviewAt);
    expect(d3.reps).toBe(3);
    expect(d3.intervalDays).toBeGreaterThan(3);

    const failed = recordDrillAttempt(d3, false, d3.nextReviewAt);
    expect(failed.reps).toBe(0);
    expect(failed.lapses).toBe(1);
    expect(failed.intervalDays).toBe(0);
    expect(failed.lastResult).toBe('failed');
    expect(failed.ease).toBeLessThan(d3.ease);
    expect(failed.nextReviewAt).toBe(d3.nextReviewAt);
  });

  it('clamps ease between 1.3 and 3.0 across repeated attempts', () => {
    let d = baseDrill;
    for (let i = 0; i < 20; i++) d = recordDrillAttempt(d, false, 1000 + i);
    expect(d.ease).toBe(1.3);

    for (let i = 0; i < 30; i++) d = recordDrillAttempt(d, true, 2000 + i);
    expect(d.ease).toBe(3.0);
  });

  it('filters and prioritizes due drills', () => {
    const dueLowLapse: DrillItem = { ...STARTER_DRILLS[0], nextReviewAt: 500, lapses: 0 };
    const dueHighLapse: DrillItem = { ...STARTER_DRILLS[1], nextReviewAt: 500, lapses: 3 };
    const future: DrillItem = { ...STARTER_DRILLS[2], nextReviewAt: 5000 };
    const earliest: DrillItem = { ...STARTER_DRILLS[3], nextReviewAt: 100 };

    const due = getDueDrills([dueLowLapse, future, dueHighLapse, earliest], 1000);
    expect(due.map((d) => d.id)).toEqual([earliest.id, dueHighLapse.id, dueLowLapse.id]);
  });

  it('ranks weakest motifs by lapses and failure rate', () => {
    const drills: DrillItem[] = [
      { ...STARTER_DRILLS[0], motifs: ['fork'], lapses: 3, lastResult: 'failed' },
      { ...STARTER_DRILLS[1], motifs: ['back_rank'], lapses: 0, lastResult: 'solved' },
      { ...STARTER_DRILLS[2], motifs: ['pin'], lapses: 1, lastResult: 'failed' },
      { ...STARTER_DRILLS[3], motifs: ['fork'], lapses: 1, lastResult: 'solved' },
    ];
    const ranked = getWeakestMotifs(drills);
    expect(ranked[0].motif).toBe('fork');
    expect(ranked[0].lapses).toBe(4);
    expect(ranked[0].total).toBe(2);
    expect(ranked[1].motif).toBe('pin');
  });

  it('merges drills without losing progress and caps at MAX_DRILLS', () => {
    const progressed: DrillItem = {
      ...STARTER_DRILLS[0],
      reps: 4,
      lapses: 1,
      ease: 2.7,
      intervalDays: 12,
      nextReviewAt: 99999,
      lastResult: 'solved',
    };
    const duplicateIncoming: DrillItem = {
      ...STARTER_DRILLS[0],
      id: 'different-id',
      reps: 0,
      lapses: 0,
      ease: 2.5,
      intervalDays: 0,
      nextReviewAt: 0,
    };

    const merged = mergeDrills([progressed], [duplicateIncoming, STARTER_DRILLS[1]]);
    expect(merged).toHaveLength(2);
    expect(merged[0].reps).toBe(4);
    expect(merged[0].intervalDays).toBe(12);

    const huge = Array.from({ length: MAX_DRILLS + 25 }, (_, i) => ({
      ...STARTER_DRILLS[0],
      id: `d-${i}`,
      fen: `4k3/8/8/8/8/8/4P3/4K3 w - - 0 ${i + 1}`,
      bestUci: `e2e${i % 2 === 0 ? '4' : '3'}`,
    }));
    // All share same board+turn & 2 moves, so test distinct FENs for cap:
    const distinct = Array.from({ length: MAX_DRILLS + 10 }, (_, i) => ({
      ...STARTER_DRILLS[0],
      id: `uniq-${i}`,
      fen: `${i}`, // raw mergeDrills keys on fen + bestUci
      bestUci: 'e2e4',
    }));
    expect(mergeDrills([], distinct).length).toBe(MAX_DRILLS);
    expect(huge.length).toBeGreaterThan(MAX_DRILLS);
  });

  it('produces 3 progressive non-LLM hint tiers without spoiling early tiers', () => {
    const forkDrill = STARTER_DRILLS[0]; // b5c7 = Nc7+
    const h1 = getDrillHint(forkDrill, 1);
    const h2 = getDrillHint(forkDrill, 2);
    const h3 = getDrillHint(forkDrill, 3);

    expect(h1).toContain('Knight');
    expect(h1).toContain('fork');
    expect(h1).not.toContain('b5');
    expect(h1).not.toContain('c7');

    expect(h2).toContain('b5');
    expect(h2).not.toContain('c7');

    expect(h3).toContain('Nxc7+');
    expect(h3).toContain('c7');
  });
});

describe('sanitizeDrill & localStorage persistence', () => {
  const store = new Map<string, string>();
  const fakeStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', fakeStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sanitizes valid drills and rejects illegal FEN/move pairs', () => {
    expect(sanitizeDrill(STARTER_DRILLS[0])).toMatchObject({
      id: STARTER_DRILLS[0].id,
      bestUci: 'b5c7',
      bestSan: 'Nxc7+',
    });
    expect(sanitizeDrill({ ...STARTER_DRILLS[0], bestUci: 'a1h8' })).toBeNull();
    expect(sanitizeDrill({ id: 'bad', fen: 'not-a-fen', bestUci: 'e2e4' })).toBeNull();
    expect(sanitizeDrill(null)).toBeNull();
  });

  it('roundtrips drills through localStorage and handles corrupted/throwing/missing storage safely', () => {
    saveDrills([...STARTER_DRILLS]);
    const loaded = loadDrills();
    expect(loaded).toHaveLength(STARTER_DRILLS.length);
    expect(loaded[0].bestSan).toBe('Nxc7+');

    localStorage.setItem(DRILLS_STORAGE_KEY, '{bad json');
    expect(loadDrills()).toEqual([]);

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('quota exceeded');
      },
    });
    expect(loadDrills()).toEqual([]);
    expect(() => saveDrills([...STARTER_DRILLS])).not.toThrow();

    vi.stubGlobal('localStorage', undefined);
    expect(loadDrills()).toEqual([]);
    expect(() => saveDrills([...STARTER_DRILLS])).not.toThrow();
  });
});
