import { Chess } from 'chess.js';
import {
  analyzePositionInsights,
  classifyMoveGrade,
  estimatePerformanceElo,
  findKeyMoments,
  summarizePhaseAccuracy,
  type PhaseAccuracySummary,
} from './chessInsights';
import { extractDrillsFromGame, type DrillItem } from './drills';
import {
  movePlayed,
  summarizeReviews,
  winShareLost,
  type MoveReview,
  type WhiteScore,
} from './live/review';
import { getBookDepth, identifyOpening } from './openings';
import { uciToSan, START_FEN } from './sessions';

export interface PositionEval {
  score: WhiteScore;
  bestUci?: string;
  secondScore?: WhiteScore;
  secondUci?: string;
  pv?: string[];
}

export interface ReviewProgress {
  current: number;
  total: number;
}

export interface EstimatedEloSummary {
  white: number | null;
  black: number | null;
  overall: number | null;
}

export interface AnalyzeGameMeta {
  openingName?: string;
  sourceSessionName?: string;
}

export interface GradeGameOptions {
  bookDepth?: number;
  includeMotifs?: boolean;
}

export interface GameReviewResult {
  reviews: MoveReview[];
  positionEvals: PositionEval[];
  phaseSummary: PhaseAccuracySummary;
  estimatedElo: EstimatedEloSummary;
  keyMoments: number[];
  drills: DrillItem[];
}

const MAX_REVIEW_MOTIFS = 4;

function isStandardStartFen(fen: string): boolean {
  const startPrefix = START_FEN.split(' ').slice(0, 4).join(' ');
  return fen.trim().split(/\s+/).slice(0, 4).join(' ') === startPrefix;
}

function extractTopMotifIds(fen: string, bestUci?: string, pv?: string[]): string[] {
  try {
    const insights = analyzePositionInsights(fen, bestUci, pv);
    const ids: string[] = [];
    for (const motif of insights.motifs) {
      if (!ids.includes(motif.id)) {
        ids.push(motif.id);
        if (ids.length >= MAX_REVIEW_MOTIFS) break;
      }
    }
    return ids;
  } catch {
    return [];
  }
}

function computeEstimatedElo(
  reviews: MoveReview[],
  firstMoveIsBlack: boolean
): EstimatedEloSummary {
  const overallSummary = summarizeReviews(reviews);
  const whiteReviews = reviews.filter((_, idx) => (firstMoveIsBlack ? idx % 2 === 1 : idx % 2 === 0));
  const blackReviews = reviews.filter((_, idx) => (firstMoveIsBlack ? idx % 2 === 0 : idx % 2 === 1));
  const whiteSummary = summarizeReviews(whiteReviews);
  const blackSummary = summarizeReviews(blackReviews);

  return {
    white: whiteSummary ? estimatePerformanceElo(whiteSummary.accuracy) : null,
    black: blackSummary ? estimatePerformanceElo(blackSummary.accuracy) : null,
    overall: overallSummary ? estimatePerformanceElo(overallSummary.accuracy) : null,
  };
}

/**
 * Pure function that calculates move reviews and grades given positions, moves, and engine evaluations.
 */
export function gradeGamePositions(
  positions: string[],
  moves: string[],
  positionEvals: PositionEval[],
  options?: GradeGameOptions
): MoveReview[] {
  const reviews: MoveReview[] = [];
  const bookDepth = options?.bookDepth ?? 0;
  const includeMotifs = options?.includeMotifs ?? true;

  for (let i = 0; i < moves.length; i++) {
    const prevFen = positions[i];
    const nextFen = positions[i + 1];
    const beforeEval = positionEvals[i];
    const afterEval = positionEvals[i + 1];

    if (!prevFen || !nextFen || !beforeEval || !afterEval) {
      reviews.push({ grade: 'good', lostPct: 0 });
      continue;
    }

    const played = movePlayed(prevFen, nextFen);
    const lost = winShareLost(prevFen, beforeEval.score, afterEval.score);
    const g = classifyMoveGrade({
      prevFen,
      afterFen: nextFen,
      playedUci: played?.uci ?? '',
      bestUci: beforeEval.bestUci,
      beforeScore: beforeEval.score,
      afterScore: afterEval.score,
      secondBestScore: beforeEval.secondScore,
      isBookMove: i < bookDepth,
    });

    let bestSan: string | undefined;
    if (beforeEval.bestUci && (!played || played.uci !== beforeEval.bestUci)) {
      try {
        bestSan = uciToSan(prevFen, beforeEval.bestUci);
      } catch {
        bestSan = undefined;
      }
    }

    const motifs = includeMotifs ? extractTopMotifIds(prevFen, beforeEval.bestUci, beforeEval.pv) : [];

    reviews.push({
      grade: g,
      lostPct: Math.round(lost * 100),
      ...(bestSan && bestSan !== moves[i] ? { bestSan } : {}),
      ...(motifs.length > 0 ? { motifs } : {}),
    });
  }

  return reviews;
}

/**
 * Generates all intermediate FENs for a game from a starting FEN and list of SAN moves.
 */
export function generateGamePositions(moves: string[], startFen: string = START_FEN): string[] {
  const positions: string[] = [startFen];
  const chess = new Chess(startFen);

  for (const san of moves) {
    try {
      chess.move(san);
      positions.push(chess.fen());
    } catch {
      break;
    }
  }

  return positions;
}

/**
 * Runs a standalone Stockfish worker to evaluate every position in a game with MultiPV 2.
 */
export async function analyzeFullGame(
  moves: string[],
  startFen: string = START_FEN,
  depth: number = 10,
  onProgress?: (progress: ReviewProgress) => void,
  signal?: AbortSignal,
  meta?: AnalyzeGameMeta
): Promise<GameReviewResult> {
  const positions = generateGamePositions(moves, startFen);
  if (positions.length <= 1) {
    return {
      reviews: [],
      positionEvals: [{ score: { cp: 0 } }],
      phaseSummary: { opening: null, middlegame: null, endgame: null },
      estimatedElo: { white: null, black: null, overall: null },
      keyMoments: [],
      drills: [],
    };
  }

  if (signal?.aborted) {
    throw new DOMException('Analysis aborted', 'AbortError');
  }

  const standardStart = isStandardStartFen(startFen);
  const bookDepth = standardStart ? getBookDepth(moves) : 0;
  const bookEvalDepth = Math.min(6, depth);

  const wasmSupported =
    typeof WebAssembly === 'object' &&
    WebAssembly.validate(Uint8Array.of(0x0, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00));
  const workerUrl = wasmSupported ? '/stockfish-19-lite-single.js' : '/stockfish-19-asm.js';
  const worker = new Worker(workerUrl);

  const terminate = () => {
    try {
      worker.onmessage = null;
      worker.onerror = null;
      worker.postMessage('quit');
      worker.terminate();
    } catch {
      // ignore
    }
  };

  let rejectActive: ((reason?: unknown) => void) | null = null;

  const onAbort = () => {
    terminate();
    const reject = rejectActive;
    rejectActive = null;
    reject?.(new DOMException('Analysis aborted', 'AbortError'));
  };

  const onWorkerError = () => {
    terminate();
    const reject = rejectActive;
    rejectActive = null;
    reject?.(new Error('Stockfish worker failed during game review'));
  };

  worker.addEventListener('error', onWorkerError, { once: true });
  if (signal) {
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    // 1. Wait for uciok
    await new Promise<void>((resolve, reject) => {
      rejectActive = reject;
      const timer = setTimeout(() => {
        worker.removeEventListener('message', handler);
        if (rejectActive === reject) rejectActive = null;
        reject(new Error('Engine timeout initializing UCI'));
      }, 10000);
      const handler = (event: MessageEvent) => {
        const line = String(event.data);
        if (line === 'uciok') {
          clearTimeout(timer);
          worker.removeEventListener('message', handler);
          if (rejectActive === reject) rejectActive = null;
          resolve();
        }
      };
      worker.addEventListener('message', handler);
      worker.postMessage('uci');
    });

    worker.postMessage('setoption name MultiPV value 2');

    // 2. Evaluate positions sequentially
    const positionEvals: PositionEval[] = [];

    for (let i = 0; i < positions.length; i++) {
      if (signal?.aborted) {
        throw new DOMException('Analysis aborted', 'AbortError');
      }

      const fen = positions[i];
      const posChess = new Chess(fen);
      if (posChess.isGameOver()) {
        const score: WhiteScore = posChess.isCheckmate()
          ? { mate: posChess.turn() === 'w' ? -1 : 1 }
          : { cp: 0 };
        positionEvals.push({ score });
        onProgress?.({ current: i + 1, total: positions.length });
        continue;
      }

      const isBlackToMove = posChess.turn() === 'b';
      const targetDepth = i < bookDepth ? bookEvalDepth : depth;

      const evalResult = await new Promise<PositionEval>((resolve, reject) => {
        rejectActive = reject;
        let currentScore: WhiteScore = { cp: 0 };
        let currentBestUci: string | undefined = undefined;
        let currentPv: string[] | undefined = undefined;
        let secondScore: WhiteScore | undefined = undefined;
        let secondUci: string | undefined = undefined;

        const lineHandler = (event: MessageEvent) => {
          const line = String(event.data);
          if (line.startsWith('info depth')) {
            if (line.includes(' upperbound') || line.includes(' lowerbound')) {
              return;
            }
            const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
            const multipv = multipvMatch ? parseInt(multipvMatch[1], 10) : 1;

            const scoreMatch = line.match(/score (cp|mate) (-?\d+)/);
            let parsedScore: WhiteScore | undefined;
            if (scoreMatch) {
              const type = scoreMatch[1];
              const val = parseInt(scoreMatch[2], 10);
              const absVal = isBlackToMove ? -val : val;
              parsedScore = type === 'cp' ? { cp: absVal } : { mate: absVal };
            }

            const pvMatch = line.match(/\bpv\s+(.+)$/);
            const pvTokens = pvMatch ? pvMatch[1].trim().split(/\s+/).filter(Boolean) : [];

            if (multipv === 1) {
              if (parsedScore) currentScore = parsedScore;
              if (pvTokens.length > 0) {
                currentBestUci = pvTokens[0];
                currentPv = pvTokens;
              }
            } else if (multipv === 2) {
              if (parsedScore) secondScore = parsedScore;
              if (pvTokens.length > 0) {
                secondUci = pvTokens[0];
              }
            }
          } else if (line.startsWith('bestmove')) {
            worker.removeEventListener('message', lineHandler);
            if (rejectActive === reject) rejectActive = null;
            const match = line.match(/^bestmove\s+(\S+)/);
            if (match && match[1] !== '(none)') {
              currentBestUci = match[1];
            }
            resolve({
              score: currentScore,
              ...(currentBestUci ? { bestUci: currentBestUci } : {}),
              ...(secondScore ? { secondScore } : {}),
              ...(secondUci ? { secondUci } : {}),
              ...(currentPv && currentPv.length > 0 ? { pv: currentPv } : {}),
            });
          }
        };

        worker.addEventListener('message', lineHandler);
        worker.postMessage(`position fen ${fen}`);
        worker.postMessage(`go depth ${targetDepth}`);
      });

      positionEvals.push(evalResult);
      onProgress?.({ current: i + 1, total: positions.length });
    }

    const reviews = gradeGamePositions(positions, moves, positionEvals, { bookDepth });
    const firstMoveIsBlack = startFen.trim().split(/\s+/)[1] === 'b';
    const phaseSummary = summarizePhaseAccuracy(positions, reviews, firstMoveIsBlack);
    const estimatedElo = computeEstimatedElo(reviews, firstMoveIsBlack);
    const keyMoments = findKeyMoments(
      reviews,
      positionEvals.map((e) => e.score)
    );
    const detectedOpeningName =
      meta?.openingName ?? (standardStart ? identifyOpening(moves, positions.at(-1))?.name : undefined);
    const drills = extractDrillsFromGame(positions, moves, positionEvals, reviews, {
      ...(detectedOpeningName ? { openingName: detectedOpeningName } : {}),
      ...(meta?.sourceSessionName ? { sourceSessionName: meta.sourceSessionName } : {}),
    });

    return {
      reviews,
      positionEvals,
      phaseSummary,
      estimatedElo,
      keyMoments,
      drills,
    };
  } finally {
    rejectActive = null;
    worker.removeEventListener('error', onWorkerError);
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
    terminate();
  }
}
