export type PieceType = 'q' | 'r' | 'b' | 'n' | 'p';

export const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
};

export interface SideMaterial {
  points: number;
  captured: PieceType[];
  pieceCounts: Record<PieceType, number>;
}

export interface MaterialBalance {
  white: SideMaterial;
  black: SideMaterial;
  /** Positive: White leads by X points; negative: Black leads by X points; 0: equal */
  diff: number;
}

const START_COUNTS: Record<PieceType, number> = {
  p: 8,
  n: 2,
  b: 2,
  r: 2,
  q: 1,
};

const PIECE_ORDER: PieceType[] = ['q', 'r', 'b', 'n', 'p'];

/**
 * Calculates pieces remaining, pieces captured, point totals, and material advantage.
 */
export function getMaterialBalance(fen: string): MaterialBalance {
  const boardPart = fen.split(' ')[0] || '';
  const whiteCounts: Record<PieceType, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  const blackCounts: Record<PieceType, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };

  for (const char of boardPart) {
    if (char === '/' || (char >= '1' && char <= '8')) continue;
    const lower = char.toLowerCase() as PieceType;
    if (!(lower in START_COUNTS)) continue;

    if (char >= 'A' && char <= 'Z') {
      whiteCounts[lower]++;
    } else {
      blackCounts[lower]++;
    }
  }

  let whitePoints = 0;
  let blackPoints = 0;
  for (const p of PIECE_ORDER) {
    whitePoints += whiteCounts[p] * PIECE_VALUES[p];
    blackPoints += blackCounts[p] * PIECE_VALUES[p];
  }

  // Pieces captured by White are Black pieces that are missing
  const whiteCaptured: PieceType[] = [];
  for (const p of PIECE_ORDER) {
    const missing = Math.max(0, START_COUNTS[p] - blackCounts[p]);
    for (let i = 0; i < missing; i++) {
      whiteCaptured.push(p);
    }
  }

  // Pieces captured by Black are White pieces that are missing
  const blackCaptured: PieceType[] = [];
  for (const p of PIECE_ORDER) {
    const missing = Math.max(0, START_COUNTS[p] - whiteCounts[p]);
    for (let i = 0; i < missing; i++) {
      blackCaptured.push(p);
    }
  }

  return {
    white: {
      points: whitePoints,
      captured: whiteCaptured,
      pieceCounts: whiteCounts,
    },
    black: {
      points: blackPoints,
      captured: blackCaptured,
      pieceCounts: blackCounts,
    },
    diff: whitePoints - blackPoints,
  };
}
