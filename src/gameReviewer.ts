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
    const bestSan =
      beforeEval.bestUci && (!played || played.uci !== beforeEval.bestUci)
        ? uciToSan(prevFen, beforeEval.bestUci)
        : undefined;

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

  const wasmSupported =
    typeof WebAssembly === 'object' &&
    WebAssembly.validate(Uint8Array.of(0x0, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00));
  const workerUrl = wasmSupported ? '/stockfish-19-lite-single.js' : '/stockfish-19-asm.js';
  const worker = new Worker(workerUrl);

  const terminate = () => {
    try {
      worker.postMessage('quit');
      worker.terminate();
    } catch {
      // ignore
    }
  };

  if (signal) {
    signal.addEventListener('abort', terminate, { once: true });
  }

  try {
    // 1. Wait for uciok
    await new Promise<void>((resolve, reject) => {
      const handler = (event: MessageEvent) => {
        const line = String(event.data);
        if (line === 'uciok') {
          worker.removeEventListener('message', handler);
          resolve();
        }
      };
      worker.addEventListener('message', handler);
      worker.postMessage('uci');
      setTimeout(() => reject(new Error('Engine timeout initializing UCI')), 10000);
    });

    worker.postMessage('setoption name MultiPV value 1');

    // 2. Evaluate positions sequentially
    const positionEvals: PositionEval[] = [];

    for (let i = 0; i < positions.length; i++) {
      if (signal?.aborted) {
        throw new DOMException('Analysis aborted', 'AbortError');
      }

      const fen = positions[i];
      const isBlackToMove = fen.includes(' b ');

      const evalResult = await new Promise<PositionEval>((resolve) => {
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
            const match = line.match(/^bestmove\s+(\S+)/);
            if (match && match[1] !== '(none)') {
              currentBestUci = currentBestUci || match[1];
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
    terminate();
  }
}
