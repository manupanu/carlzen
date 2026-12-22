import { createHash } from 'crypto';
import { mkdirSync } from 'fs';
import path from 'path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const MAX_SESSIONS = 50;
const MAX_HISTORY_LENGTH = 1000;
const MAX_ID_LENGTH = 128;
const MAX_SESSION_NAME_LENGTH = 100;
const MAX_FEN_LENGTH = 200;
const MAX_SAN_LENGTH = 20;
const MAX_BEST_SAN_LENGTH = 12;
const MAX_PAYLOAD_BYTES = 1_000_000;
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

const SQUARE_RE = /^[a-h][1-8]$/;

type Grade = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

/** How good a played move was; mirrors `MoveReview` in src/live/review.ts. */
interface MoveReview {
  grade: Grade;
  lostPct: number;
  bestSan?: string;
}

interface HistEntry {
  fen: string;
  san: string;
  review?: MoveReview;
}

const GRADES: Grade[] = ['best', 'good', 'inaccuracy', 'mistake', 'blunder'];

export class SyncValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncValidationError';
  }
}

export function sanitizeReview(value: unknown): MoveReview | undefined {
  if (!isObject(value) || typeof value.grade !== 'string' || !GRADES.includes(value.grade as Grade)) {
    return undefined;
  }

  const lostPct =
    typeof value.lostPct === 'number' && Number.isFinite(value.lostPct)
      ? Math.min(100, Math.max(0, Math.round(value.lostPct)))
      : 0;
  const review: MoveReview = { grade: value.grade as Grade, lostPct };
  if (
    typeof value.bestSan === 'string' &&
    value.bestSan.trim().length > 0 &&
    value.bestSan.length <= MAX_BEST_SAN_LENGTH
  ) {
    review.bestSan = value.bestSan;
  }
  return review;
}

interface SessionRecord {
  id: string;
  name: string;
  fen: string;
  orientation: 'white' | 'black';
  undoStack: HistEntry[];
  redoStack: HistEntry[];
  lastMove?: { from: string; to: string } | null;
  updatedAt: number;
}

export interface SyncState {
  sessions: SessionRecord[];
  activeSessionId: string;
  updatedAt: number;
}

interface DbHandle {
  dbPath: string;
  db: DatabaseSync;
  selectDocument: StatementSync;
  upsertDocument: StatementSync;
}

let handle: DbHandle | null = null;

function resolveDbPath(): string {
  return process.env.SYNC_DB_PATH?.trim() || path.join(process.cwd(), 'data', 'carlzen-sync.db');
}

function getDb(): DbHandle {
  const dbPath = resolveDbPath();
  if (handle && handle.dbPath === dbPath) {
    return handle;
  }

  closeSyncDb();

  if (dbPath !== ':memory:') {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sync_documents (
      token_hash TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    )
  `);

  const selectDocument = db.prepare(
    'SELECT payload FROM sync_documents WHERE token_hash = ?'
  );

  const upsertDocument = db.prepare(`
    INSERT INTO sync_documents (token_hash, payload, updated_at, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(token_hash) DO UPDATE SET
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `);

  handle = { dbPath, db, selectDocument, upsertDocument };
  return handle;
}

export function closeSyncDb(): void {
  if (!handle) return;
  try {
    handle.db.close();
  } finally {
    handle = null;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function sanitizeToken(token: unknown): string {
  if (typeof token !== 'string') {
    throw new SyncValidationError('Sync token must be a string.');
  }

  const trimmed = token.trim();
  if (!trimmed) {
    throw new SyncValidationError('Sync token is required.');
  }

  if (trimmed.length < 16) {
    throw new SyncValidationError('Sync token must be at least 16 characters.');
  }

  if (trimmed.length > 128) {
    throw new SyncValidationError('Sync token must be 128 characters or fewer.');
  }

  if (hasControlChars(trimmed)) {
    throw new SyncValidationError('Sync token contains invalid control characters.');
  }

  return trimmed;
}

function toTimestamp(value: unknown, fallback: number, maxTimestamp = Date.now() + MAX_CLOCK_SKEW_MS): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.min(Math.trunc(value), maxTimestamp);
}

function sanitizeHistoryEntry(value: unknown): HistEntry | null {
  if (
    !isObject(value) ||
    typeof value.fen !== 'string' ||
    typeof value.san !== 'string' ||
    value.fen.trim().length === 0 ||
    value.fen.length > MAX_FEN_LENGTH ||
    value.san.trim().length === 0 ||
    value.san.length > MAX_SAN_LENGTH
  ) {
    return null;
  }

  const review = sanitizeReview(value.review);
  return review ? { fen: value.fen, san: value.san, review } : { fen: value.fen, san: value.san };
}

function sanitizeMove(value: unknown): { from: string; to: string } | null {
  if (
    !isObject(value) ||
    typeof value.from !== 'string' ||
    typeof value.to !== 'string' ||
    !SQUARE_RE.test(value.from) ||
    !SQUARE_RE.test(value.to)
  ) {
    return null;
  }

  return { from: value.from, to: value.to };
}

function sanitizeSession(value: unknown, index: number, documentUpdatedAt: number): SessionRecord | null {
  if (
    !isObject(value) ||
    typeof value.id !== 'string' ||
    value.id.trim().length === 0 ||
    value.id.length > MAX_ID_LENGTH
  ) {
    return null;
  }

  const undoStack = Array.isArray(value.undoStack)
    ? value.undoStack
        .slice(-MAX_HISTORY_LENGTH)
        .map(sanitizeHistoryEntry)
        .filter((entry): entry is HistEntry => entry !== null)
    : [];
  const redoStack = Array.isArray(value.redoStack)
    ? value.redoStack
        .slice(-MAX_HISTORY_LENGTH)
        .map(sanitizeHistoryEntry)
        .filter((entry): entry is HistEntry => entry !== null)
    : [];

  return {
    id: value.id,
    name:
      typeof value.name === 'string' && value.name.trim().length > 0
        ? value.name.slice(0, MAX_SESSION_NAME_LENGTH)
        : `Game ${index + 1}`,
    fen:
      typeof value.fen === 'string' && value.fen.trim().length > 0 && value.fen.length <= MAX_FEN_LENGTH
        ? value.fen
        : START_FEN,
    orientation: value.orientation === 'black' ? 'black' : 'white',
    undoStack,
    redoStack,
    lastMove: sanitizeMove(value.lastMove),
    updatedAt: toTimestamp(value.updatedAt, documentUpdatedAt),
  };
}

function createDefaultSession(updatedAt: number): SessionRecord {
  return {
    id: updatedAt.toString(36),
    name: 'Game 1',
    fen: START_FEN,
    orientation: 'white',
    undoStack: [],
    redoStack: [],
    lastMove: null,
    updatedAt,
  };
}

function sanitizeState(value: unknown): SyncState {
  if (!isObject(value)) {
    throw new SyncValidationError('Sync state must be an object.');
  }

  if (!Array.isArray(value.sessions)) {
    throw new SyncValidationError('Sync sessions must be an array.');
  }

  const updatedAt = toTimestamp(value.updatedAt, 0);
  const sessions = value.sessions
    .slice(0, MAX_SESSIONS)
    .map((session, index) => sanitizeSession(session, index, updatedAt))
    .filter((session): session is SessionRecord => session !== null);

  const dedupedSessions = Array.from(
    new Map(sessions.map((session) => [session.id, session] as const)).values()
  );

  const safeSessions = dedupedSessions.length > 0 ? dedupedSessions : [createDefaultSession(updatedAt)];
  const activeSessionId =
    typeof value.activeSessionId === 'string' &&
    safeSessions.some((session) => session.id === value.activeSessionId)
      ? value.activeSessionId
      : safeSessions[0].id;

  return {
    sessions: safeSessions,
    activeSessionId,
    updatedAt,
  };
}

function parseStoredState(payload: string): SyncState | null {
  try {
    return sanitizeState(JSON.parse(payload));
  } catch {
    return null;
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function readSyncState(token: unknown): SyncState | null {
  const normalizedToken = sanitizeToken(token);
  const { selectDocument } = getDb();
  const row = selectDocument.get(hashToken(normalizedToken)) as { payload: string } | undefined;

  if (!row) {
    return null;
  }

  return parseStoredState(row.payload);
}

export function writeSyncState(token: unknown, incomingState: unknown): SyncState {
  const normalizedToken = sanitizeToken(token);
  const nextState = sanitizeState(incomingState);
  const serialized = JSON.stringify(nextState);

  if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new SyncValidationError('Sync state is too large.');
  }

  const { db, selectDocument, upsertDocument } = getDb();
  const key = hashToken(normalizedToken);
  const now = Date.now();

  db.exec('BEGIN IMMEDIATE');
  try {
    const row = selectDocument.get(key) as { payload: string } | undefined;
    const existingState = row ? parseStoredState(row.payload) : null;

    if (existingState && existingState.updatedAt > nextState.updatedAt) {
      db.exec('COMMIT');
      return existingState;
    }

    upsertDocument.run(key, serialized, nextState.updatedAt, now);
    db.exec('COMMIT');
    return nextState;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors so the original failure propagates.
    }
    throw error;
  }
}
