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
const MAX_UCI_LENGTH = 10;
const MAX_MOTIFS = 4;
const MAX_MOTIF_LENGTH = 24;
const MAX_DRILLS = 200;
const MAX_INTERVAL_DAYS = 3650;
const MAX_REPS_OR_LAPSES = 10_000;
const MAX_DRILL_FUTURE_MS = 10 * 365 * 24 * 60 * 60 * 1000;
const MAX_PAYLOAD_BYTES = 1_000_000;
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

const SQUARE_RE = /^[a-h][1-8]$/;

export type Grade =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'missed_win';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';
export type CoachLevel = 'beginner' | 'club' | 'advanced';
export type CoachStyle = 'direct' | 'socratic' | 'encouraging';
export type BoardTheme = 'sage' | 'walnut' | 'slate' | 'ocean';

/** How good a played move was; mirrors `MoveReview` in src/live/review.ts. */
export interface MoveReview {
  grade: Grade;
  lostPct: number;
  bestSan?: string;
  motifs?: string[];
}

interface HistEntry {
  fen: string;
  san: string;
  review?: MoveReview;
}

export interface SyncDrillItem {
  id: string;
  fen: string;
  bestUci: string;
  bestSan: string;
  playedSan?: string;
  grade?: Grade;
  motifs: string[];
  phase?: GamePhase;
  openingName?: string;
  sourceSessionName?: string;
  createdAt: number;
  nextReviewAt: number;
  intervalDays: number;
  ease: number;
  reps: number;
  lapses: number;
  lastResult?: 'solved' | 'failed';
}

export interface CoachPreferences {
  coachLevel: CoachLevel;
  coachStyle: CoachStyle;
  boardTheme: BoardTheme;
  soundEnabled: boolean;
  showThreat: boolean;
}

const VALID_GRADES = new Set<Grade>([
  'book',
  'brilliant',
  'great',
  'best',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
  'missed_win',
]);

const VALID_PHASES = new Set<GamePhase>(['opening', 'middlegame', 'endgame']);
const VALID_COACH_LEVELS = new Set<CoachLevel>(['beginner', 'club', 'advanced']);
const VALID_COACH_STYLES = new Set<CoachStyle>(['direct', 'socratic', 'encouraging']);
const VALID_BOARD_THEMES = new Set<BoardTheme>(['sage', 'walnut', 'slate', 'ocean']);

export class SyncValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncValidationError';
  }
}

function stripControlChars(value: string): string {
  let cleaned = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 32 && code !== 127) cleaned += value[i];
  }
  return cleaned;
}

function sanitizeMotifs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const motifs: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const cleaned = stripControlChars(item).trim().slice(0, MAX_MOTIF_LENGTH);
    if (!cleaned) continue;
    if (!motifs.includes(cleaned)) {
      motifs.push(cleaned);
    }
    if (motifs.length >= MAX_MOTIFS) break;
  }
  return motifs;
}

export function sanitizeReview(value: unknown): MoveReview | undefined {
  if (!isObject(value) || typeof value.grade !== 'string' || !VALID_GRADES.has(value.grade as Grade)) {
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
  const motifs = sanitizeMotifs(value.motifs);
  if (motifs.length > 0) {
    review.motifs = motifs;
  }
  return review;
}

function sanitizeDrill(value: unknown, documentUpdatedAt: number): SyncDrillItem | null {
  if (!isObject(value)) return null;

  if (
    typeof value.id !== 'string' ||
    value.id.trim().length === 0 ||
    value.id.length > MAX_ID_LENGTH ||
    hasControlChars(value.id)
  ) {
    return null;
  }

  if (
    typeof value.fen !== 'string' ||
    value.fen.trim().length === 0 ||
    value.fen.length > MAX_FEN_LENGTH ||
    hasControlChars(value.fen)
  ) {
    return null;
  }

  if (
    typeof value.bestUci !== 'string' ||
    value.bestUci.trim().length < 4 ||
    value.bestUci.length > MAX_UCI_LENGTH ||
    hasControlChars(value.bestUci)
  ) {
    return null;
  }

  if (
    typeof value.bestSan !== 'string' ||
    value.bestSan.trim().length === 0 ||
    value.bestSan.length > MAX_SAN_LENGTH ||
    hasControlChars(value.bestSan)
  ) {
    return null;
  }

  const createdAt = toTimestamp(value.createdAt, documentUpdatedAt);
  const maxNextReviewAt = Date.now() + MAX_DRILL_FUTURE_MS;
  const nextReviewAt = toTimestamp(value.nextReviewAt, createdAt, maxNextReviewAt);
  const intervalDays =
    typeof value.intervalDays === 'number' && Number.isFinite(value.intervalDays)
      ? Math.min(MAX_INTERVAL_DAYS, Math.max(0, value.intervalDays))
      : 0;
  const ease =
    typeof value.ease === 'number' && Number.isFinite(value.ease)
      ? Math.min(3.0, Math.max(1.3, value.ease))
      : 2.5;
  const reps =
    typeof value.reps === 'number' && Number.isFinite(value.reps)
      ? Math.min(MAX_REPS_OR_LAPSES, Math.max(0, Math.trunc(value.reps)))
      : 0;
  const lapses =
    typeof value.lapses === 'number' && Number.isFinite(value.lapses)
      ? Math.min(MAX_REPS_OR_LAPSES, Math.max(0, Math.trunc(value.lapses)))
      : 0;

  const drill: SyncDrillItem = {
    id: value.id,
    fen: value.fen,
    bestUci: value.bestUci,
    bestSan: value.bestSan,
    motifs: sanitizeMotifs(value.motifs),
    createdAt,
    nextReviewAt,
    intervalDays,
    ease,
    reps,
    lapses,
  };

  if (
    typeof value.playedSan === 'string' &&
    value.playedSan.trim().length > 0 &&
    value.playedSan.length <= MAX_SAN_LENGTH &&
    !hasControlChars(value.playedSan)
  ) {
    drill.playedSan = value.playedSan;
  }

  if (typeof value.grade === 'string' && VALID_GRADES.has(value.grade as Grade)) {
    drill.grade = value.grade as Grade;
  }

  if (typeof value.phase === 'string' && VALID_PHASES.has(value.phase as GamePhase)) {
    drill.phase = value.phase as GamePhase;
  }

  if (typeof value.openingName === 'string') {
    const cleaned = stripControlChars(value.openingName).trim().slice(0, MAX_SESSION_NAME_LENGTH);
    if (cleaned) drill.openingName = cleaned;
  }

  if (typeof value.sourceSessionName === 'string') {
    const cleaned = stripControlChars(value.sourceSessionName).trim().slice(0, MAX_SESSION_NAME_LENGTH);
    if (cleaned) drill.sourceSessionName = cleaned;
  }

  if (value.lastResult === 'solved' || value.lastResult === 'failed') {
    drill.lastResult = value.lastResult;
  }

  return drill;
}

function sanitizeDrills(value: unknown, documentUpdatedAt: number): SyncDrillItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const deduped = new Map<string, SyncDrillItem>();
  for (const item of value) {
    const drill = sanitizeDrill(item, documentUpdatedAt);
    if (!drill) continue;
    deduped.set(drill.id, drill);
    if (deduped.size >= MAX_DRILLS) break;
  }
  return Array.from(deduped.values());
}

export function sanitizePreferences(value: unknown): CoachPreferences | undefined {
  if (!isObject(value)) return undefined;
  return {
    coachLevel:
      typeof value.coachLevel === 'string' && VALID_COACH_LEVELS.has(value.coachLevel as CoachLevel)
        ? (value.coachLevel as CoachLevel)
        : 'club',
    coachStyle:
      typeof value.coachStyle === 'string' && VALID_COACH_STYLES.has(value.coachStyle as CoachStyle)
        ? (value.coachStyle as CoachStyle)
        : 'direct',
    boardTheme:
      typeof value.boardTheme === 'string' && VALID_BOARD_THEMES.has(value.boardTheme as BoardTheme)
        ? (value.boardTheme as BoardTheme)
        : 'sage',
    soundEnabled: typeof value.soundEnabled === 'boolean' ? value.soundEnabled : true,
    showThreat: typeof value.showThreat === 'boolean' ? value.showThreat : false,
  };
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
  drills?: SyncDrillItem[];
  preferences?: CoachPreferences;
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

  const state: SyncState = {
    sessions: safeSessions,
    activeSessionId,
    updatedAt,
  };

  if (value.drills !== undefined) {
    const drills = sanitizeDrills(value.drills, updatedAt);
    if (drills !== undefined) {
      state.drills = drills;
    }
  }

  if (value.preferences !== undefined) {
    const preferences = sanitizePreferences(value.preferences);
    if (preferences !== undefined) {
      state.preferences = preferences;
    }
  }

  return state;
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
