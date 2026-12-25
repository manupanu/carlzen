import { Chess } from 'chess.js';
import type { HistEntry, Session } from './SessionTabs';
import { gradeSymbol, sanitizeReview, type MoveReview } from './live/review';

export const START_FEN = new Chess().fen();

export interface MultiPvLine {
  multipv: number;
  pv: string[];
  cp?: number;
  mate?: number;
}

export function cpToPercent(cp: number): number {
  const capped = Math.max(-1000, Math.min(1000, cp));
  return 50 + (capped / 1000) * 45;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function normalizeHistoryEntry(value: unknown): HistEntry | null {
  if (!isObject(value) || typeof value.fen !== 'string' || typeof value.san !== 'string') {
    return null;
  }

  const review = sanitizeReview(value.review);
  return review ? { fen: value.fen, san: value.san, review } : { fen: value.fen, san: value.san };
}

export function isValidFen(fen: string): boolean {
  try {
    new Chess(fen);
    return true;
  } catch {
    return false;
  }
}

export function createSession(
  name: string,
  overrides: Partial<Session> = {},
  timestamp = Date.now()
): Session {
  return {
    id: overrides.id ?? `${timestamp.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    fen: overrides.fen ?? START_FEN,
    orientation: overrides.orientation ?? 'white',
    undoStack: overrides.undoStack ?? [],
    redoStack: overrides.redoStack ?? [],
    lastMove: overrides.lastMove ?? null,
    updatedAt: overrides.updatedAt ?? timestamp,
  };
}

export function normalizeSession(value: unknown, index: number, fallbackUpdatedAt = Date.now()): Session | null {
  if (!isObject(value) || typeof value.id !== 'string') {
    return null;
  }

  const undoStack = Array.isArray(value.undoStack)
    ? value.undoStack.map(normalizeHistoryEntry).filter((entry): entry is HistEntry => entry !== null)
    : [];
  const redoStack = Array.isArray(value.redoStack)
    ? value.redoStack.map(normalizeHistoryEntry).filter((entry): entry is HistEntry => entry !== null)
    : [];
  const lastMove =
    isObject(value.lastMove) && typeof value.lastMove.from === 'string' && typeof value.lastMove.to === 'string'
      ? { from: value.lastMove.from, to: value.lastMove.to }
      : null;

  const rawFen = typeof value.fen === 'string' && value.fen.trim() ? value.fen.trim() : START_FEN;
  const fen = isValidFen(rawFen) ? rawFen : START_FEN;

  return {
    id: value.id,
    name: typeof value.name === 'string' && value.name.trim() ? value.name : `Game ${index + 1}`,
    fen,
    orientation: value.orientation === 'black' ? 'black' : 'white',
    undoStack,
    redoStack,
    lastMove,
    updatedAt:
      typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) && value.updatedAt >= 0
        ? Math.trunc(value.updatedAt)
        : fallbackUpdatedAt,
  };
}

export function normalizeSessions(value: unknown, fallbackUpdatedAt = Date.now()): Session[] {
  const sessions = Array.isArray(value)
    ? value
        .map((session, index) => normalizeSession(session, index, fallbackUpdatedAt))
        .filter((session): session is Session => session !== null)
    : [];

  const deduped = Array.from(new Map(sessions.map((session) => [session.id, session] as const)).values());
  return deduped.length > 0 ? deduped : [createSession('Game 1', {}, fallbackUpdatedAt)];
}

export function isTrivialState(sessions: Session[], activeSessionId: string): boolean {
  if (sessions.length !== 1) {
    return false;
  }

  const [session] = sessions;
  return (
    session.name === 'Game 1' &&
    session.fen === START_FEN &&
    session.orientation === 'white' &&
    session.undoStack.length === 0 &&
    session.redoStack.length === 0 &&
    !session.lastMove &&
    activeSessionId === session.id
  );
}

export function uciLineToSan(fen: string, uciMoves: string[]): string[] {
  let game: Chess;
  try {
    game = new Chess(fen);
  } catch {
    return [];
  }
  const sanMoves: string[] = [];

  for (const move of uciMoves) {
    try {
      const played = game.move(move);
      sanMoves.push(played.san);
    } catch {
      break;
    }
  }

  return sanMoves;
}

export function isSamePvLine(left: MultiPvLine, right: MultiPvLine): boolean {
  return (
    left.multipv === right.multipv &&
    left.cp === right.cp &&
    left.mate === right.mate &&
    left.pv.length === right.pv.length &&
    left.pv.every((move, index) => move === right.pv[index])
  );
}

export function uciToSan(fen: string, uciMove: string): string {
  const game = new Chess(fen);
  const move = game.move(uciMove);
  return move.san;
}

export interface ParsedPgnGame {
  title: string;
  headers: Record<string, string>;
  startFen: string;
  moves: string[];
  finalFen: string;
  lastMove: { from: string; to: string } | null;
  result?: string;
}

const PGN_HEADER_RE = /^\s*\[([A-Za-z0-9_]+)\s+"((?:\\.|[^"\\])*)"\]\s*$/;
const PGN_RESULT_TOKENS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

function cleanHeaderValue(value: string | undefined): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed === '?' || trimmed === '-') return '';
  return trimmed;
}

function splitPgnChunks(pgnText: string): string[] {
  const normalized = pgnText.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const chunks: string[] = [];
  let current: string[] = [];
  let seenHeader = false;
  let seenMovetext = false;
  let seenBlankAfterHeader = false;
  const headerKeys = new Set<string>();

  const flush = () => {
    const joined = current.join('\n').trim();
    if (joined) chunks.push(joined);
    current = [];
    seenHeader = false;
    seenMovetext = false;
    seenBlankAfterHeader = false;
    headerKeys.clear();
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const headerMatch = PGN_HEADER_RE.exec(line);
    if (headerMatch) {
      const key = headerMatch[1];
      if (seenMovetext || (seenBlankAfterHeader && (key === 'Event' || headerKeys.has(key)))) {
        flush();
      }
      seenHeader = true;
      seenBlankAfterHeader = false;
      headerKeys.add(key);
      current.push(line);
    } else if (!trimmed) {
      if (seenHeader && !seenMovetext) {
        seenBlankAfterHeader = true;
      }
      current.push(line);
    } else {
      seenMovetext = true;
      current.push(line);
    }
  }
  flush();

  // If no headers appeared anywhere and there is a single chunk containing multiple
  // blank-line-separated games, split only if the whole chunk doesn't parse as one game.
  if (chunks.length === 1 && !PGN_HEADER_RE.test(chunks[0].split('\n')[0])) {
    const single = new Chess();
    let parsesWhole = true;
    try {
      single.loadPgn(chunks[0]);
    } catch {
      parsesWhole = false;
    }
    if (!parsesWhole) {
      const parts = chunks[0]
        .split(/\n\s*\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length > 1) return parts;
    }
  }

  return chunks;
}

function stripPgnAnnotations(movetext: string): string {
  // Remove brace comments and semicolon comments
  let text = movetext.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
  // Remove nested parenthesized variations
  let prev = '';
  while (prev !== text) {
    prev = text;
    text = text.replace(/\([^()]*\)/g, ' ');
  }
  // Remove NAGs ($1, $2, etc.) and move numbers (1., 1..., 12.)
  text = text.replace(/\$\d+/g, ' ').replace(/\b\d+\.+/g, ' ');
  return text;
}

function parseSinglePgnChunk(chunk: string): Omit<ParsedPgnGame, 'title'> | null {
  const headers: Record<string, string> = {};
  const movetextLines: string[] = [];

  for (const line of chunk.split('\n')) {
    const m = PGN_HEADER_RE.exec(line);
    if (m) {
      headers[m[1]] = m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    } else {
      movetextLines.push(line);
    }
  }

  const rawFenHeader = headers.FEN?.trim();
  const hasCustomFen = Boolean(rawFenHeader && isValidFen(rawFenHeader));
  const startFen = hasCustomFen && rawFenHeader ? rawFenHeader : START_FEN;

  const game = new Chess(startFen);
  let loaded = false;

  try {
    const pgnGame = new Chess();
    pgnGame.loadPgn(chunk);
    const loadedHeaders = pgnGame.getHeaders();
    for (const [k, v] of Object.entries(loadedHeaders)) {
      if (typeof v === 'string' && !(k in headers)) {
        headers[k] = v;
      }
    }
    const verbose = pgnGame.history({ verbose: true });
    if (verbose.length > 0 || hasCustomFen) {
      const last = verbose.at(-1);
      const result = cleanHeaderValue(headers.Result) || undefined;
      return {
        headers,
        startFen,
        moves: verbose.map((m) => m.san),
        finalFen: pgnGame.fen(),
        lastMove: last ? { from: last.from, to: last.to } : null,
        ...(result ? { result } : {}),
      };
    }
    loaded = true;
  } catch {
    loaded = false;
  }

  if (!loaded) {
    const cleaned = stripPgnAnnotations(movetextLines.join(' '));
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    let parsedResult = cleanHeaderValue(headers.Result) || undefined;

    for (const rawToken of tokens) {
      if (PGN_RESULT_TOKENS.has(rawToken)) {
        if (!parsedResult) parsedResult = rawToken;
        break;
      }
      const token = rawToken.replace(/[!?]+$/, '');
      if (!token) continue;
      try {
        game.move(token);
      } catch {
        return null;
      }
    }

    const verbose = game.history({ verbose: true });
    if (verbose.length === 0 && !hasCustomFen) {
      return null;
    }

    const last = verbose.at(-1);
    return {
      headers,
      startFen,
      moves: verbose.map((m) => m.san),
      finalFen: game.fen(),
      lastMove: last ? { from: last.from, to: last.to } : null,
      ...(parsedResult ? { result: parsedResult } : {}),
    };
  }

  return null;
}

/**
 * Parses one or more PGN games from text, extracting headers, custom FENs, and validated moves.
 */
export function parsePgnGames(pgnText: string): ParsedPgnGame[] {
  const chunks = splitPgnChunks(pgnText);
  if (chunks.length === 0) return [];

  const parsed: Array<Omit<ParsedPgnGame, 'title'>> = [];
  for (const chunk of chunks) {
    const item = parseSinglePgnChunk(chunk);
    if (item) parsed.push(item);
  }

  return parsed.map((game, index) => {
    const white = cleanHeaderValue(game.headers.White);
    const black = cleanHeaderValue(game.headers.Black);
    const event = cleanHeaderValue(game.headers.Event);

    let title: string;
    if (white && black) {
      title = `${white} vs ${black}`;
    } else if (event) {
      title = event;
    } else if (white) {
      title = white;
    } else if (black) {
      title = black;
    } else {
      title = parsed.length > 1 ? `Imported Game ${index + 1}` : 'Imported Game';
    }

    return { title, ...game };
  });
}

export interface UciLinePreview {
  fen: string;
  lastMove?: { from: string; to: string };
  sanList: string[];
}

/**
 * Applies a UCI move sequence up to `upToPly` moves without mutating any game session.
 * Returns null if `startFen` is invalid or if `upToPly > 0` and the first move is illegal.
 */
export function applyUciLineToFen(
  startFen: string,
  uciMoves: string[],
  upToPly: number
): UciLinePreview | null {
  let game: Chess;
  try {
    game = new Chess(startFen);
  } catch {
    return null;
  }

  const limit = Math.max(0, Math.min(Math.trunc(upToPly), uciMoves.length));
  const sanList: string[] = [];
  let lastMove: { from: string; to: string } | undefined;

  for (let i = 0; i < limit; i++) {
    try {
      const played = game.move(uciMoves[i]);
      sanList.push(played.san);
      lastMove = { from: played.from, to: played.to };
    } catch {
      if (i === 0) return null;
      break;
    }
  }

  return {
    fen: game.fen(),
    ...(lastMove ? { lastMove } : {}),
    sanList,
  };
}

function escapePgnHeaderValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function formatPgnDate(timestamp: number): string {
  const date = new Date(Number.isFinite(timestamp) && timestamp > 0 ? timestamp : Date.now());
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

function formatReviewAnnotation(san: string, review?: MoveReview): { nag: string; comment?: string } {
  if (!review) return { nag: '' };

  let nag = '';
  if (
    review.grade === 'brilliant' ||
    review.grade === 'great' ||
    review.grade === 'inaccuracy' ||
    review.grade === 'mistake' ||
    review.grade === 'blunder'
  ) {
    nag = gradeSymbol(review.grade);
  } else if (review.grade === 'missed_win') {
    nag = '?';
  }

  const parts: string[] = [];
  if (review.grade === 'missed_win') {
    parts.push('Missed win');
  }
  if (review.bestSan && review.bestSan !== san) {
    parts.push(`Best: ${review.bestSan}`);
  }
  if (review.motifs && review.motifs.length > 0) {
    parts.push(review.motifs.join(', '));
  }

  return {
    nag,
    ...(parts.length > 0 ? { comment: parts.join('; ') } : {}),
  };
}

/**
 * Exports a session as an annotated PGN string including NAGs (`!!`, `!`, `?!`, `?`, `??`)
 * and best-move comments from move reviews.
 */
export function exportAnnotatedPgn(session: Session, startFen?: string): string {
  const entries = [...session.undoStack, ...session.redoStack];
  const initialFen =
    startFen && isValidFen(startFen)
      ? startFen
      : entries.length > 0 && isValidFen(entries[0].fen)
        ? entries[0].fen
        : isValidFen(session.fen)
          ? session.fen
          : START_FEN;

  const game = new Chess(initialFen);
  const tokens: string[] = [];
  let hadCommentBefore = false;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const turnBefore = game.turn();
    const moveNumber = game.moveNumber();

    let playedSan = entry.san;
    try {
      const moved = game.move(entry.san);
      playedSan = moved.san;
    } catch {
      break;
    }

    if (turnBefore === 'w') {
      tokens.push(`${moveNumber}.`);
    } else if (i === 0 || hadCommentBefore) {
      tokens.push(`${moveNumber}...`);
    }

    const { nag, comment } = formatReviewAnnotation(playedSan, entry.review);
    tokens.push(`${playedSan}${nag}`);
    if (comment) {
      tokens.push(`{ ${comment} }`);
      hadCommentBefore = true;
    } else {
      hadCommentBefore = false;
    }
  }

  let result = '*';
  if (game.isCheckmate()) {
    result = game.turn() === 'w' ? '0-1' : '1-0';
  } else if (game.isDraw()) {
    result = '1/2-1/2';
  }

  const headerLines = [
    `[Event "${escapePgnHeaderValue(session.name || 'CarlZen Game')}"]`,
    '[Site "CarlZen"]',
    `[Date "${formatPgnDate(session.updatedAt)}"]`,
  ];
  if (initialFen !== START_FEN) {
    headerLines.push('[SetUp "1"]');
    headerLines.push(`[FEN "${escapePgnHeaderValue(initialFen)}"]`);
  }
  headerLines.push(`[Result "${result}"]`);

  const movetext = tokens.length > 0 ? `${tokens.join(' ')} ${result}` : result;
  return `${headerLines.join('\n')}\n\n${movetext}`;
}
