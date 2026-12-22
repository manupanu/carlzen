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
  sanitizeReview,
  writeSyncState,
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
