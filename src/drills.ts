import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { analyzePositionInsights, detectGamePhase, type GamePhase } from './chessInsights';
import type { Grade, MoveReview, WhiteScore } from './live/review';

export interface DrillItem {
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

export interface DrillEvalInput {
  score: WhiteScore;
  bestUci?: string;
  pv?: string[];
}

export interface ExtractDrillsMeta {
  openingName?: string;
  sourceSessionName?: string;
  now?: number;
}

export interface MotifWeakness {
  motif: string;
  total: number;
  lapses: number;
  failed: number;
  failureRate: number;
}

export const DRILLS_STORAGE_KEY = 'carlzen-drills-v1';
export const MAX_DRILLS = 200;

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_EASE = 1.3;
const MAX_EASE = 3.0;
const DEFAULT_EASE = 2.5;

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

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

const MOTIF_HINT_LABELS: Record<string, string> = {
  fork: 'fork',
  pin: 'pin',
  skewer: 'skewer',
  discovered_attack: 'discovered attack',
  hanging_piece: 'hanging piece capture',
  back_rank: 'back-rank tactic',
  mate_threat: 'checkmate pattern',
  sacrifice: 'tactical sacrifice',
  passed_pawn: 'passed pawn push',
  isolated_pawn: 'isolated pawn pressure',
  doubled_pawn: 'pawn structure target',
  open_file: 'open file control',
  outpost: 'outpost',
  king_safety: 'attack on the exposed king',
  bishop_pair: 'bishop pair advantage',
};

function hashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function drillDedupKey(fen: string, bestUci: string): string {
  const parts = fen.trim().split(/\s+/);
  const posKey = parts.slice(0, 2).join(' ');
  return `${posKey}|${bestUci.toLowerCase()}`;
}

function buildDrillId(fen: string, bestUci: string): string {
  return `drill-${hashString(drillDedupKey(fen, bestUci))}`;
}

function resolveBestMove(
  fen: string,
  bestUci?: string,
  bestSan?: string
): { uci: string; san: string } | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  if (bestUci) {
    try {
      const played = chess.move(bestUci);
      return {
        uci: `${played.from}${played.to}${played.promotion ?? ''}`,
        san: played.san,
      };
    } catch {
      // Fallback to bestSan below
    }
  }

  if (bestSan) {
    try {
      const chess2 = new Chess(fen);
      const played = chess2.move(bestSan);
      return {
        uci: `${played.from}${played.to}${played.promotion ?? ''}`,
        san: played.san,
      };
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Extracts tactical/mistake drills from a reviewed game (blunders, missed wins, mistakes,
 * and major inaccuracies with lostPct >= 8).
 */
export function extractDrillsFromGame(
  positions: string[],
  moves: string[],
  evals: (DrillEvalInput | undefined)[],
  reviews: (MoveReview | undefined)[],
  meta?: ExtractDrillsMeta
): DrillItem[] {
  const now = meta?.now ?? Date.now();
  const drills: DrillItem[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < moves.length; i++) {
    const review = reviews[i];
    const fen = positions[i];
    if (!review || !fen) continue;

    const qualifies =
      review.grade === 'blunder' ||
      review.grade === 'missed_win' ||
      review.grade === 'mistake' ||
      (review.grade === 'inaccuracy' && review.lostPct >= 8);
    if (!qualifies) continue;

    const evalEntry = evals[i];
    const resolved = resolveBestMove(fen, evalEntry?.bestUci, review.bestSan);
    if (!resolved) continue;
    if (resolved.san === moves[i]) continue;

    const key = drillDedupKey(fen, resolved.uci);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const phase = detectGamePhase(fen, i);
    const motifs =
      review.motifs && review.motifs.length > 0
        ? review.motifs.slice(0, 4)
        : analyzePositionInsights(fen, resolved.uci, evalEntry?.pv)
            .motifs.map((m) => m.id)
            .slice(0, 4);

    const drill: DrillItem = {
      id: buildDrillId(fen, resolved.uci),
      fen,
      bestUci: resolved.uci,
      bestSan: resolved.san,
      playedSan: moves[i],
      grade: review.grade,
      motifs,
      phase,
      ...(meta?.openingName ? { openingName: meta.openingName } : {}),
      ...(meta?.sourceSessionName ? { sourceSessionName: meta.sourceSessionName } : {}),
      createdAt: now,
      nextReviewAt: now,
      intervalDays: 0,
      ease: DEFAULT_EASE,
      reps: 0,
      lapses: 0,
    };

    drills.push(drill);
  }

  return drills;
}

/**
 * Updates spaced-repetition scheduling (SM-2 style) for a drill attempt.
 */
export function recordDrillAttempt(
  drill: DrillItem,
  solved: boolean,
  now = Date.now()
): DrillItem {
  const currentEase = Number.isFinite(drill.ease)
    ? Math.min(MAX_EASE, Math.max(MIN_EASE, drill.ease))
    : DEFAULT_EASE;

  if (solved) {
    const reps = drill.reps + 1;
    let intervalDays: number;
    if (reps === 1) {
      intervalDays = 1;
    } else if (reps === 2) {
      intervalDays = 3;
    } else {
      intervalDays = Math.min(180, Math.max(1, Math.round(Math.max(1, drill.intervalDays) * currentEase)));
    }
    const ease = Math.min(MAX_EASE, Math.round((currentEase + 0.1) * 100) / 100);
    return {
      ...drill,
      reps,
      intervalDays,
      ease,
      nextReviewAt: now + intervalDays * DAY_MS,
      lastResult: 'solved',
    };
  }

  const ease = Math.max(MIN_EASE, Math.round((currentEase - 0.2) * 100) / 100);
  return {
    ...drill,
    reps: 0,
    lapses: drill.lapses + 1,
    intervalDays: 0,
    ease,
    nextReviewAt: now,
    lastResult: 'failed',
  };
}

/**
 * Returns drills due at or before `now`, ordered by most overdue and highest lapses first.
 */
export function getDueDrills(drills: DrillItem[], now = Date.now()): DrillItem[] {
  return drills
    .filter((drill) => drill.nextReviewAt <= now)
    .sort((a, b) => {
      if (a.nextReviewAt !== b.nextReviewAt) return a.nextReviewAt - b.nextReviewAt;
      if (a.lapses !== b.lapses) return b.lapses - a.lapses;
      return a.createdAt - b.createdAt;
    });
}

/**
 * Aggregates weakness statistics by motif across all drills for the Weakness Profile.
 */
export function getWeakestMotifs(drills: DrillItem[]): MotifWeakness[] {
  const stats = new Map<string, { total: number; lapses: number; failed: number }>();

  for (const drill of drills) {
    const isFailed = drill.lastResult === 'failed' || drill.lapses > 0;
    for (const motif of drill.motifs) {
      const entry = stats.get(motif) ?? { total: 0, lapses: 0, failed: 0 };
      entry.total += 1;
      entry.lapses += drill.lapses;
      if (isFailed) entry.failed += 1;
      stats.set(motif, entry);
    }
  }

  const result: MotifWeakness[] = [];
  for (const [motif, entry] of stats.entries()) {
    result.push({
      motif,
      total: entry.total,
      lapses: entry.lapses,
      failed: entry.failed,
      failureRate: entry.total > 0 ? Math.round((entry.failed / entry.total) * 1000) / 1000 : 0,
    });
  }

  result.sort((a, b) => {
    if (b.lapses !== a.lapses) return b.lapses - a.lapses;
    if (b.failureRate !== a.failureRate) return b.failureRate - a.failureRate;
    if (b.total !== a.total) return b.total - a.total;
    return a.motif.localeCompare(b.motif);
  });

  return result;
}

/**
 * Merges incoming drills into existing drills, preserving user SM-2 progress and capping at MAX_DRILLS.
 */
export function mergeDrills(existing: DrillItem[], incoming: DrillItem[]): DrillItem[] {
  const merged: DrillItem[] = [];
  const byKey = new Map<string, number>();

  for (const item of existing) {
    const key = drillDedupKey(item.fen, item.bestUci);
    if (byKey.has(key)) continue;
    byKey.set(key, merged.length);
    merged.push({ ...item, motifs: item.motifs.slice(0, 4) });
  }

  for (const item of incoming) {
    const key = drillDedupKey(item.fen, item.bestUci);
    const existingIdx = byKey.get(key);
    if (existingIdx !== undefined) {
      const prev = merged[existingIdx];
      merged[existingIdx] = {
        ...prev,
        motifs: prev.motifs.length > 0 ? prev.motifs : item.motifs.slice(0, 4),
        phase: prev.phase ?? item.phase,
        openingName: prev.openingName ?? item.openingName,
        sourceSessionName: prev.sourceSessionName ?? item.sourceSessionName,
        playedSan: prev.playedSan ?? item.playedSan,
        grade: prev.grade ?? item.grade,
      };
    } else {
      byKey.set(key, merged.length);
      merged.push({ ...item, motifs: item.motifs.slice(0, 4) });
    }
  }

  return merged.slice(0, MAX_DRILLS);
}

/**
 * Produces a progressive non-LLM hint for a drill:
 * - Tier 1: motif / piece type nudge (no squares revealed)
 * - Tier 2: source square and theme (no target square revealed)
 * - Tier 3: full best move SAN and coordinates
 */
export function getDrillHint(drill: DrillItem, tier: 1 | 2 | 3): string {
  const fromSq = drill.bestUci.slice(0, 2) as Square;
  const toSq = drill.bestUci.slice(2, 4) as Square;

  let pieceName = 'piece';
  let isCapture = false;
  let isCheck = false;

  try {
    const chess = new Chess(drill.fen);
    const piece = chess.get(fromSq);
    if (piece) pieceName = PIECE_NAMES[piece.type];
    const played = chess.move(drill.bestUci);
    isCapture = Boolean(played.captured);
    isCheck = chess.isCheck();
  } catch {
    // Fallback to string-only hints
  }

  const primaryMotif = drill.motifs[0];
  const motifPhrase = primaryMotif ? (MOTIF_HINT_LABELS[primaryMotif] ?? primaryMotif.replace(/_/g, ' ')) : null;

  if (tier === 1) {
    if (motifPhrase) {
      return `Look for a ${motifPhrase} with your ${pieceName}.`;
    }
    if (isCheck) {
      return `Look for a forcing check with your ${pieceName}.`;
    }
    return `Look for the strongest move with your ${pieceName}.`;
  }

  if (tier === 2) {
    if (motifPhrase) {
      return `Move your ${pieceName} from ${fromSq} to create a ${motifPhrase}.`;
    }
    if (isCheck) {
      return `Move your ${pieceName} from ${fromSq} to deliver a forcing check.`;
    }
    if (isCapture) {
      return `Look for a winning capture with your ${pieceName} on ${fromSq}.`;
    }
    return `Activate your ${pieceName} from ${fromSq}.`;
  }

  return `Play ${drill.bestSan} (${fromSq} → ${toSq}).`;
}

/**
 * Curated, chess.js-verified tactical starter drills so new users can practice immediately.
 */
export const STARTER_DRILLS: readonly DrillItem[] = [
  {
    id: 'starter-fork-1',
    fen: 'r1b1kb1r/ppp2ppp/2np1q2/1N2p3/2B1P3/8/PPPP1PPP/R1BQK2R w KQkq - 0 7',
    bestUci: 'b5c7',
    bestSan: 'Nxc7+',
    motifs: ['fork'],
    phase: 'middlegame',
    openingName: 'Italian Game',
    sourceSessionName: 'Starter Tactics',
    createdAt: 0,
    nextReviewAt: 0,
    intervalDays: 0,
    ease: DEFAULT_EASE,
    reps: 0,
    lapses: 0,
  },
  {
    id: 'starter-back-rank-1',
    fen: '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1',
    bestUci: 'e1e8',
    bestSan: 'Re8#',
    motifs: ['back_rank', 'mate_threat'],
    phase: 'endgame',
    sourceSessionName: 'Starter Tactics',
    createdAt: 0,
    nextReviewAt: 0,
    intervalDays: 0,
    ease: DEFAULT_EASE,
    reps: 0,
    lapses: 0,
  },
  {
    id: 'starter-pin-1',
    fen: 'r3k2r/ppp2ppp/4q3/8/8/8/PPP2PPP/3R1K2 w kq - 0 1',
    bestUci: 'd1e1',
    bestSan: 'Re1',
    motifs: ['pin'],
    phase: 'middlegame',
    sourceSessionName: 'Starter Tactics',
    createdAt: 0,
    nextReviewAt: 0,
    intervalDays: 0,
    ease: DEFAULT_EASE,
    reps: 0,
    lapses: 0,
  },
  {
    id: 'starter-skewer-1',
    fen: '4k2q/8/8/8/8/8/8/R3K3 w - - 0 1',
    bestUci: 'a1a8',
    bestSan: 'Ra8+',
    motifs: ['skewer'],
    phase: 'endgame',
    sourceSessionName: 'Starter Tactics',
    createdAt: 0,
    nextReviewAt: 0,
    intervalDays: 0,
    ease: DEFAULT_EASE,
    reps: 0,
    lapses: 0,
  },
  {
    id: 'starter-discovered-1',
    fen: '3q2k1/ppp2ppp/5r2/8/8/3B4/PPP2PPP/3Q2K1 w - - 0 1',
    bestUci: 'd3h7',
    bestSan: 'Bxh7+',
    motifs: ['discovered_attack', 'sacrifice'],
    phase: 'middlegame',
    sourceSessionName: 'Starter Tactics',
    createdAt: 0,
    nextReviewAt: 0,
    intervalDays: 0,
    ease: DEFAULT_EASE,
    reps: 0,
    lapses: 0,
  },
  {
    id: 'starter-sacrifice-1',
    fen: '5r1k/6pp/7N/3Q4/8/8/5PPP/6K1 w - - 0 1',
    bestUci: 'd5g8',
    bestSan: 'Qg8+',
    motifs: ['sacrifice', 'mate_threat'],
    phase: 'middlegame',
    sourceSessionName: 'Starter Tactics',
    createdAt: 0,
    nextReviewAt: 0,
    intervalDays: 0,
    ease: DEFAULT_EASE,
    reps: 0,
    lapses: 0,
  },
  {
    id: 'starter-mate-1',
    fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    bestUci: 'h5f7',
    bestSan: 'Qxf7#',
    motifs: ['mate_threat'],
    phase: 'opening',
    openingName: 'Open Game',
    sourceSessionName: 'Starter Tactics',
    createdAt: 0,
    nextReviewAt: 0,
    intervalDays: 0,
    ease: DEFAULT_EASE,
    reps: 0,
    lapses: 0,
  },
];

/** Validates and normalizes an unknown value into a safe DrillItem, or null if malformed. */
export function sanitizeDrill(value: unknown): DrillItem | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;

  if (typeof v.id !== 'string' || !v.id.trim()) return null;
  if (typeof v.fen !== 'string' || typeof v.bestUci !== 'string') return null;

  const resolved = resolveBestMove(v.fen.trim(), v.bestUci.trim());
  if (!resolved) return null;

  const motifs: string[] = [];
  if (Array.isArray(v.motifs)) {
    for (const m of v.motifs) {
      if (typeof m !== 'string') continue;
      const trimmed = m.trim();
      if (trimmed.length > 0 && trimmed.length <= 24 && !motifs.includes(trimmed)) {
        motifs.push(trimmed);
        if (motifs.length >= 4) break;
      }
    }
  }

  const createdAt =
    typeof v.createdAt === 'number' && Number.isFinite(v.createdAt) && v.createdAt >= 0
      ? Math.trunc(v.createdAt)
      : 0;
  const nextReviewAt =
    typeof v.nextReviewAt === 'number' && Number.isFinite(v.nextReviewAt) && v.nextReviewAt >= 0
      ? Math.trunc(v.nextReviewAt)
      : createdAt;
  const intervalDays =
    typeof v.intervalDays === 'number' && Number.isFinite(v.intervalDays) && v.intervalDays >= 0
      ? Math.min(365, Math.trunc(v.intervalDays))
      : 0;
  const ease =
    typeof v.ease === 'number' && Number.isFinite(v.ease)
      ? Math.min(MAX_EASE, Math.max(MIN_EASE, Math.round(v.ease * 100) / 100))
      : DEFAULT_EASE;
  const reps =
    typeof v.reps === 'number' && Number.isFinite(v.reps) && v.reps >= 0 ? Math.trunc(v.reps) : 0;
  const lapses =
    typeof v.lapses === 'number' && Number.isFinite(v.lapses) && v.lapses >= 0
      ? Math.trunc(v.lapses)
      : 0;

  const drill: DrillItem = {
    id: v.id.trim().slice(0, 64),
    fen: v.fen.trim(),
    bestUci: resolved.uci,
    bestSan: typeof v.bestSan === 'string' && v.bestSan.trim() ? v.bestSan.trim().slice(0, 12) : resolved.san,
    motifs,
    createdAt,
    nextReviewAt,
    intervalDays,
    ease,
    reps,
    lapses,
  };

  if (typeof v.playedSan === 'string' && v.playedSan.trim()) {
    drill.playedSan = v.playedSan.trim().slice(0, 12);
  }
  if (typeof v.grade === 'string' && VALID_GRADES.has(v.grade as Grade)) {
    drill.grade = v.grade as Grade;
  }
  if (typeof v.phase === 'string' && VALID_PHASES.has(v.phase as GamePhase)) {
    drill.phase = v.phase as GamePhase;
  }
  if (typeof v.openingName === 'string' && v.openingName.trim()) {
    drill.openingName = v.openingName.trim().slice(0, 80);
  }
  if (typeof v.sourceSessionName === 'string' && v.sourceSessionName.trim()) {
    drill.sourceSessionName = v.sourceSessionName.trim().slice(0, 80);
  }
  if (v.lastResult === 'solved' || v.lastResult === 'failed') {
    drill.lastResult = v.lastResult;
  }

  return drill;
}

/** Loads persisted drills from localStorage safely without throwing. */
export function loadDrills(): DrillItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(DRILLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeDrill)
      .filter((item): item is DrillItem => item !== null)
      .slice(0, MAX_DRILLS);
  } catch {
    return [];
  }
}

/** Saves drills to localStorage safely without throwing. */
export function saveDrills(drills: DrillItem[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DRILLS_STORAGE_KEY, JSON.stringify(drills.slice(0, MAX_DRILLS)));
  } catch {
    // Ignore storage quota or restricted environment errors
  }
}
