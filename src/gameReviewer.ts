import { Chess } from 'chess.js';
import { grade, movePlayed, winShareLost, type MoveReview, type WhiteScore } from './live/review';
import { uciToSan, START_FEN } from './sessions';

export interface PositionEval {
  score: WhiteScore;
  bestUci?: string;
}

export interface ReviewProgress {
  current: number;
  total: number;
}

export interface GameReviewResult {
  reviews: MoveReview[];
  positionEvals: PositionEval[];
}

/**
 * Pure function that calculates move reviews and grades given positions, moves, and engine evaluations.
 */
export function gradeGamePositions(
  positions: string[],
  moves: string[],
  positionEvals: PositionEval[]
): MoveReview[] {
  const reviews: MoveReview[] = [];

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
    const playedBest = Boolean(played && beforeEval.bestUci && played.uci === beforeEval.bestUci);
    const g = grade(lost, playedBest);
    let bestSan: string | undefined;
    if (beforeEval.bestUci && (!played || played.uci !== beforeEval.bestUci)) {
      try {
        bestSan = uciToSan(prevFen, beforeEval.bestUci);
      } catch {
        bestSan = undefined;
      }
    }

    reviews.push({
      grade: g,
      lostPct: Math.round(lost * 100),
      ...(bestSan && bestSan !== moves[i] ? { bestSan } : {}),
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
 * Runs a standalone Stockfish worker to evaluate every position in a game.
 */
export async function analyzeFullGame(
  moves: string[],
  startFen: string = START_FEN,
  depth: number = 10,
  onProgress?: (progress: ReviewProgress) => void,
  signal?: AbortSignal
): Promise<GameReviewResult> {
  const positions = generateGamePositions(moves, startFen);
  if (positions.length <= 1) {
    return { reviews: [], positionEvals: [{ score: { cp: 0 } }] };
  }

  if (signal?.aborted) {
    throw new DOMException('Analysis aborted', 'AbortError');
  }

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

    worker.postMessage('setoption name MultiPV value 1');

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

      const evalResult = await new Promise<PositionEval>((resolve, reject) => {
        rejectActive = reject;
        let currentScore: WhiteScore = { cp: 0 };
        let currentBestUci: string | undefined = undefined;

        const lineHandler = (event: MessageEvent) => {
          const line = String(event.data);
          if (line.startsWith('info depth')) {
            const scoreMatch = line.match(/score (cp|mate) (-?\d+)/);
            if (scoreMatch) {
              const type = scoreMatch[1];
              const val = parseInt(scoreMatch[2], 10);
              const absVal = isBlackToMove ? -val : val;
              if (type === 'cp') currentScore = { cp: absVal };
              else currentScore = { mate: absVal };
            }
            const pvMatch = line.match(/\bpv\s+(\S+)/);
            if (pvMatch) {
              currentBestUci = pvMatch[1];
            }
          } else if (line.startsWith('bestmove')) {
            worker.removeEventListener('message', lineHandler);
            if (rejectActive === reject) rejectActive = null;
            const match = line.match(/^bestmove\s+(\S+)/);
            if (match && match[1] !== '(none)') {
              currentBestUci = match[1];
            }
            resolve({ score: currentScore, bestUci: currentBestUci });
          }
        };

        worker.addEventListener('message', lineHandler);
        worker.postMessage(`position fen ${fen}`);
        worker.postMessage(`go depth ${depth}`);
      });

      positionEvals.push(evalResult);
      onProgress?.({ current: i + 1, total: positions.length });
    }

    const reviews = gradeGamePositions(positions, moves, positionEvals);
    return { reviews, positionEvals };
  } finally {
    rejectActive = null;
    worker.removeEventListener('error', onWorkerError);
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
    terminate();
  }
}
