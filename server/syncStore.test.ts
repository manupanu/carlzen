import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'crypto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  SyncValidationError,
  closeSyncDb,
  readSyncState,
  sanitizePreferences,
  sanitizeReview,
  writeSyncState,
  type Grade,
} from './syncStore';

const dir = mkdtempSync(path.join(tmpdir(), 'carlzen-sync-'));
const dbPath = path.join(dir, 'sync.db');
process.env.SYNC_DB_PATH = dbPath;

afterAll(() => {
  closeSyncDb();
  rmSync(dir, { recursive: true, force: true });
});

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const stateWith = (undoStack: unknown[], updatedAt = 1000) => ({
  activeSessionId: 's1',
  updatedAt,
  sessions: [
    {
      id: 's1',
      name: 'Game 1',
      fen: FEN,
      orientation: 'white',
      undoStack,
      redoStack: [],
      lastMove: null,
      updatedAt,
    },
  ],
});

describe('syncStore', () => {
  it('stores and returns a review with the move', () => {
    const review = { grade: 'blunder', lostPct: 45, bestSan: 'e4' };
    writeSyncState('token-a-0123456789', stateWith([{ fen: FEN, san: 'g4', review }]));
    const back = readSyncState('token-a-0123456789');
    expect(back?.sessions[0].undoStack).toEqual([{ fen: FEN, san: 'g4', review }]);
  });

  it('drops a malformed review or whitespace-only bestSan but keeps the move', () => {
    writeSyncState(
      'token-b-0123456789',
      stateWith([
        { fen: FEN, san: 'e4', review: { grade: 'awful', lostPct: 3 } },
        { fen: FEN, san: 'e5', review: 'blunder' },
        { fen: FEN, san: 'Nf3', review: { grade: 'mistake', lostPct: 12, bestSan: '   ' } },
      ]),
    );
    const moves = readSyncState('token-b-0123456789')?.sessions[0].undoStack;
    expect(moves).toEqual([
      { fen: FEN, san: 'e4' },
      { fen: FEN, san: 'e5' },
      { fen: FEN, san: 'Nf3', review: { grade: 'mistake', lostPct: 12 } },
    ]);
  });

  it('clamps out-of-range review values', () => {
    expect(sanitizeReview({ grade: 'mistake', lostPct: 250 })).toEqual({ grade: 'mistake', lostPct: 100 });
  });

  it('accepts all 9 grade tiers and sanitizes optional motifs on MoveReview', () => {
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
    for (const grade of allGrades) {
      expect(sanitizeReview({ grade, lostPct: 5 })).toEqual({ grade, lostPct: 5 });
    }

    expect(
      sanitizeReview({
        grade: 'brilliant',
        lostPct: 0,
        bestSan: 'Nxf7',
        motifs: ['fork', 'sacrifice\n', 'x'.repeat(40), 'pin', 'extra_fifth', '   ', 42],
      }),
    ).toEqual({
      grade: 'brilliant',
      lostPct: 0,
      bestSan: 'Nxf7',
      motifs: ['fork', 'sacrifice', 'x'.repeat(24), 'pin'],
    });

    // Empty/invalid motifs array is omitted for v1 backward compatibility
    expect(sanitizeReview({ grade: 'best', lostPct: 0, motifs: ['  ', 123] })).toEqual({
      grade: 'best',
      lostPct: 0,
    });
  });

  it('omits drills and preferences when absent for strict v1 backward compatibility', () => {
    const token = 'token-v1-compat-0123456789';
    const v1State = stateWith([{ fen: FEN, san: 'e4' }], 1000);
    const saved = writeSyncState(token, v1State);
    expect(saved).toEqual(v1State);
    expect('drills' in saved).toBe(false);
    expect('preferences' in saved).toBe(false);

    const loaded = readSyncState(token);
    expect(loaded).toEqual(v1State);
    expect(loaded && 'drills' in loaded).toBe(false);
    expect(loaded && 'preferences' in loaded).toBe(false);
  });

  it('sanitizes, caps, clamps, and persists drills and preferences', () => {
    const token = 'token-v2-drills-0123456789';
    const futureReview = Date.now() + 30 * 24 * 60 * 60 * 1000;
    const rawDrills = [
      // Invalid drills should be dropped
      null,
      { id: '', fen: FEN, bestUci: 'e2e4', bestSan: 'e4' },
      { id: 'bad-uci', fen: FEN, bestUci: 'e2', bestSan: 'e4' },
      // Valid drill with clamping and truncation
      {
        id: 'drill-clamp',
        fen: FEN,
        bestUci: 'e2e4',
        bestSan: 'e4',
        playedSan: 'h3',
        grade: 'missed_win',
        motifs: ['fork', 'pin', 'skewer', 'outpost', 'dropped'],
        phase: 'middlegame',
        openingName: 'Sicilian\n' + 'O'.repeat(120),
        sourceSessionName: 'White vs Black',
        createdAt: 1000,
        nextReviewAt: futureReview,
        intervalDays: 9999,
        ease: 0.5,
        reps: 3.9,
        lapses: -2,
        lastResult: 'solved',
      },
      // Another 205 valid drills to verify MAX_DRILLS = 200 cap
      ...Array.from({ length: 205 }, (_, i) => ({
        id: `d-${i}`,
        fen: FEN,
        bestUci: 'g1f3',
        bestSan: 'Nf3',
        motifs: [],
        createdAt: 1000,
        nextReviewAt: 2000,
        intervalDays: 1,
        ease: 4.5,
        reps: 1,
        lapses: 0,
      })),
    ];

    const saved = writeSyncState(token, {
      ...stateWith([], 2000),
      drills: rawDrills,
      preferences: {
        coachLevel: 'beginner',
        coachStyle: 'encouraging',
        boardTheme: 'ocean',
        soundEnabled: false,
        showThreat: true,
      },
    });

    expect(saved.drills).toHaveLength(200);
    expect(saved.drills![0]).toEqual({
      id: 'drill-clamp',
      fen: FEN,
      bestUci: 'e2e4',
      bestSan: 'e4',
      playedSan: 'h3',
      grade: 'missed_win',
      motifs: ['fork', 'pin', 'skewer', 'outpost'],
      phase: 'middlegame',
      openingName: ('Sicilian' + 'O'.repeat(120)).slice(0, 100),
      sourceSessionName: 'White vs Black',
      createdAt: 1000,
      nextReviewAt: Math.trunc(futureReview),
      intervalDays: 3650,
      ease: 1.3,
      reps: 3,
      lapses: 0,
      lastResult: 'solved',
    });
    expect(saved.drills![1].ease).toBe(3.0);
    expect(saved.preferences).toEqual({
      coachLevel: 'beginner',
      coachStyle: 'encouraging',
      boardTheme: 'ocean',
      soundEnabled: false,
      showThreat: true,
    });

    const loaded = readSyncState(token);
    expect(loaded).toEqual(saved);
  });

  it('sanitizes partial or invalid preferences cleanly', () => {
    expect(sanitizePreferences('invalid')).toBeUndefined();
    expect(sanitizePreferences(null)).toBeUndefined();
    expect(
      sanitizePreferences({
        coachLevel: 'invalid',
        coachStyle: 'socratic',
        boardTheme: 'neon',
        soundEnabled: 'yes',
        showThreat: true,
      }),
    ).toEqual({
      coachLevel: 'club',
      coachStyle: 'socratic',
      boardTheme: 'sage',
      soundEnabled: true,
      showThreat: true,
    });
  });

  it('rejects invalid tokens with SyncValidationError', () => {
    expect(() => readSyncState('short')).toThrow(SyncValidationError);
    expect(() => readSyncState('a'.repeat(129))).toThrow(SyncValidationError);
    expect(() => readSyncState('valid-prefix-0123\n456')).toThrow(SyncValidationError);
    expect(() => readSyncState(12345)).toThrow(SyncValidationError);
  });

  it('rejects arrays and states without a sessions array', () => {
    expect(() => writeSyncState('token-c-0123456789', [])).toThrow(SyncValidationError);
    expect(() => writeSyncState('token-c-0123456789', { updatedAt: 9999 })).toThrow(SyncValidationError);
  });

  it('enforces last-write-wins and does not let missing updatedAt overwrite newer state', () => {
    const token = 'token-d-0123456789';
    writeSyncState(token, stateWith([{ fen: FEN, san: 'e4' }], 5000));
    const older = writeSyncState(token, stateWith([{ fen: FEN, san: 'd4' }], 4000));
    expect(older.updatedAt).toBe(5000);
    expect(older.sessions[0].undoStack[0].san).toBe('e4');

    const missingTs = writeSyncState(token, {
      activeSessionId: 's1',
      sessions: stateWith([{ fen: FEN, san: 'c4' }], 5000).sessions,
    });
    expect(missingTs.updatedAt).toBe(5000);
    expect(missingTs.sessions[0].undoStack[0].san).toBe('e4');
  });

  it('clamps far-future updatedAt timestamps to prevent permanent lockout', () => {
    const token = 'token-e-0123456789';
    const farFuture = Date.now() + 365 * 24 * 60 * 60 * 1000;
    const saved = writeSyncState(token, stateWith([], farFuture));
    expect(saved.updatedAt).toBeLessThan(farFuture);
    expect(saved.updatedAt).toBeLessThanOrEqual(Date.now() + 24 * 60 * 60 * 1000 + 1000);
  });

  it('validates lastMove squares and bounds sessions, history, and string lengths', () => {
    const token = 'token-f-0123456789';
    const manySessions = Array.from({ length: 80 }, (_, i) => ({
      id: `s-${i}`,
      name: 'N'.repeat(200),
      fen: FEN,
      orientation: 'white',
      undoStack:
        i === 0
          ? Array.from({ length: 1200 }, (_, m) => ({ fen: FEN, san: `m${m}` }))
          : [],
      redoStack: [],
      lastMove: i === 0 ? { from: 'e2', to: 'z9' } : { from: 'e2', to: 'e4' },
      updatedAt: 1000,
    }));
    const saved = writeSyncState(token, { activeSessionId: 's-0', updatedAt: 1000, sessions: manySessions });
    expect(saved.sessions).toHaveLength(50);
    expect(saved.sessions[0].name).toHaveLength(100);
    expect(saved.sessions[0].undoStack).toHaveLength(1000);
    expect(saved.sessions[0].undoStack[0].san).toBe('m200');
    expect(saved.sessions[0].undoStack[999].san).toBe('m1199');
    expect(saved.sessions[0].lastMove).toBeNull();
    expect(saved.sessions[1].lastMove).toEqual({ from: 'e2', to: 'e4' });
  });

  it('recovers from corrupted stored JSON payload on write', () => {
    const token = 'token-g-0123456789';
    const hash = createHash('sha256').update(token).digest('hex');
    const rawDb = new DatabaseSync(dbPath);
    rawDb
      .prepare('INSERT OR REPLACE INTO sync_documents (token_hash, payload, updated_at, created_at) VALUES (?, ?, ?, ?)')
      .run(hash, '{not-json', 999999999, 1000);
    rawDb.close();

    expect(readSyncState(token)).toBeNull();
    const written = writeSyncState(token, stateWith([{ fen: FEN, san: 'e4' }], 1000));
    expect(written.updatedAt).toBe(1000);
    expect(readSyncState(token)?.sessions[0].undoStack[0].san).toBe('e4');
  });

  it('switches database path dynamically when SYNC_DB_PATH changes', () => {
    const secondDb = path.join(dir, 'sync-second.db');
    const prev = process.env.SYNC_DB_PATH;
    try {
      process.env.SYNC_DB_PATH = secondDb;
      expect(readSyncState('token-h-0123456789')).toBeNull();
      writeSyncState('token-h-0123456789', stateWith([{ fen: FEN, san: 'd4' }], 2000));
      expect(readSyncState('token-h-0123456789')?.sessions[0].undoStack[0].san).toBe('d4');
    } finally {
      process.env.SYNC_DB_PATH = prev;
    }
    expect(readSyncState('token-h-0123456789')).toBeNull();
  });
});
