import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  grade,
  summarizeReviews,
  whiteShare,
  winShareLost,
  type Grade,
  type MoveReview,
  type ReviewSummary,
  type WhiteScore,
} from './live/review';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';
export type MotifCategory = 'tactic' | 'positional' | 'threat';

export interface ChessMotif {
  id: string;
  label: string;
  category: MotifCategory;
  squares: string[];
  description: string;
}

export interface PositionInsights {
  phase: GamePhase;
  motifs: ChessMotif[];
  positionalSummary: string[];
  hangingPieces: string[];
}

export interface MoveClassificationInput {
  prevFen: string;
  afterFen: string;
  playedUci: string;
  bestUci?: string;
  beforeScore: WhiteScore;
  afterScore: WhiteScore;
  secondBestScore?: WhiteScore;
  isBookMove?: boolean;
}

export interface PhaseAccuracySummary {
  opening: ReviewSummary | null;
  middlegame: ReviewSummary | null;
  endgame: ReviewSummary | null;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

const ORTHOGONAL_DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const DIAGONAL_DIRS: readonly [number, number][] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const ALL_SLIDER_DIRS: readonly [number, number][] = [...ORTHOGONAL_DIRS, ...DIAGONAL_DIRS];

function oppositeColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

function colorName(color: Color): string {
  return color === 'w' ? 'White' : 'Black';
}

function squareToCoords(sq: string): [number, number] {
  const file = sq.charCodeAt(0) - 97;
  const rank = parseInt(sq[1], 10) - 1;
  return [file, rank];
}

function coordsToSquare(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return `${FILES[file]}${rank + 1}` as Square;
}

function sliderDirs(type: PieceSymbol): readonly [number, number][] {
  if (type === 'b') return DIAGONAL_DIRS;
  if (type === 'r') return ORTHOGONAL_DIRS;
  if (type === 'q') return ALL_SLIDER_DIRS;
  return [];
}

function getAllPieces(chess: Chess): Array<{ square: Square; type: PieceSymbol; color: Color }> {
  const result: Array<{ square: Square; type: PieceSymbol; color: Color }> = [];
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const cell = board[r][f];
      if (cell) {
        result.push({ square: cell.square, type: cell.type, color: cell.color });
      }
    }
  }
  return result;
}

/**
 * Detects whether a position is in the opening, middlegame, or endgame.
 */
export function detectGamePhase(fen: string, plyIndex?: number): GamePhase {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    if (plyIndex !== undefined && plyIndex < 12) return 'opening';
    return 'middlegame';
  }

  let whiteMat = 0;
  let blackMat = 0;
  let whiteQueens = 0;
  let blackQueens = 0;
  let undevelopedMinors = 0;

  for (const piece of getAllPieces(chess)) {
    if (piece.type === 'p' || piece.type === 'k') continue;
    const val = PIECE_VALUES[piece.type];
    if (piece.color === 'w') {
      whiteMat += val;
      if (piece.type === 'q') whiteQueens++;
      if ((piece.type === 'n' || piece.type === 'b') && piece.square[1] === '1') {
        undevelopedMinors++;
      }
    } else {
      blackMat += val;
      if (piece.type === 'q') blackQueens++;
      if ((piece.type === 'n' || piece.type === 'b') && piece.square[1] === '8') {
        undevelopedMinors++;
      }
    }
  }

  const totalMat = whiteMat + blackMat;

  if (
    (whiteQueens === 0 && blackQueens === 0 && totalMat <= 26) ||
    totalMat <= 18 ||
    (whiteMat <= 12 && blackMat <= 12)
  ) {
    return 'endgame';
  }

  const fullmove = chess.moveNumber();
  const fenPly = (fullmove - 1) * 2 + (chess.turn() === 'b' ? 1 : 0);
  const ply = plyIndex !== undefined ? Math.max(plyIndex, fenPly) : fenPly;

  if (
    (ply <= 14 && totalMat >= 44 && undevelopedMinors >= 2) ||
    (ply <= 20 && totalMat >= 48 && undevelopedMinors >= 3)
  ) {
    return 'opening';
  }

  return 'middlegame';
}

function flipFenTurnForNullMove(fen: string): string | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }
  if (chess.isCheck() || chess.isGameOver()) return null;
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) return null;
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  const flipped = parts.join(' ');
  try {
    new Chess(flipped);
    return flipped;
  } catch {
    return null;
  }
}

interface PrioritizedMotif {
  priority: number;
  motif: ChessMotif;
}

function getTargetsAttackedByPiece(
  chess: Chess,
  fromSq: Square,
  attackerColor: Color
): Array<{ square: Square; type: PieceSymbol }> {
  const enemy = oppositeColor(attackerColor);
  const targets: Array<{ square: Square; type: PieceSymbol }> = [];
  for (const piece of getAllPieces(chess)) {
    if (piece.color !== enemy) continue;
    const attackers = chess.attackers(piece.square, attackerColor);
    if (attackers.includes(fromSq)) {
      targets.push({ square: piece.square, type: piece.type });
    }
  }
  return targets;
}

function isForkFromSquare(
  chess: Chess,
  fromSq: Square,
  attackerType: PieceSymbol,
  attackerColor: Color
): Array<{ square: Square; type: PieceSymbol }> {
  const attackerVal = PIECE_VALUES[attackerType];
  const enemy = oppositeColor(attackerColor);
  const rawTargets = getTargetsAttackedByPiece(chess, fromSq, attackerColor);

  const qualifying = rawTargets.filter((target) => {
    if (target.type === 'p') return false;
    if (target.type === 'k') return true;
    const targetVal = PIECE_VALUES[target.type];
    if (targetVal > attackerVal) return true;
    // Undefended non-pawn piece
    const defenders = chess.attackers(target.square, enemy);
    return defenders.length === 0;
  });

  if (qualifying.length < 2) return [];
  // Require at least one high-value target or two distinct valuable targets
  const hasKing = qualifying.some((t) => t.type === 'k');
  const nonKingCount = qualifying.filter((t) => t.type !== 'k').length;
  if (hasKing && nonKingCount >= 1) return qualifying;
  if (qualifying.length >= 2) return qualifying;
  return [];
}

function detectPinsAndSkewers(
  chess: Chess,
  onlyFromSquare?: Square
): { pins: PrioritizedMotif[]; skewers: PrioritizedMotif[] } {
  const pins: PrioritizedMotif[] = [];
  const skewers: PrioritizedMotif[] = [];
  const turn = chess.turn();

  for (const piece of getAllPieces(chess)) {
    if (onlyFromSquare && piece.square !== onlyFromSquare) continue;
    const dirs = sliderDirs(piece.type);
    if (dirs.length === 0) continue;

    const enemy = oppositeColor(piece.color);
    const [sf, sr] = squareToCoords(piece.square);

    for (const [df, dr] of dirs) {
      let first: { square: Square; type: PieceSymbol; color: Color } | null = null;
      let second: { square: Square; type: PieceSymbol; color: Color } | null = null;

      let f = sf + df;
      let r = sr + dr;
      while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
        const sq = coordsToSquare(f, r)!;
        const occupant = chess.get(sq);
        if (occupant) {
          if (!first) {
            first = { square: sq, type: occupant.type, color: occupant.color };
          } else {
            second = { square: sq, type: occupant.type, color: occupant.color };
            break;
          }
        }
        f += df;
        r += dr;
      }

      if (!first || !second || first.color !== enemy || second.color !== enemy) continue;

      const firstVal = PIECE_VALUES[first.type];
      const secondVal = PIECE_VALUES[second.type];

      // Pin: less valuable enemy piece in front of King or strictly more valuable enemy piece
      if (first.type !== 'k' && secondVal > firstVal) {
        // Avoid noisy pawn-pinned-to-minor unless pinned to King or Queen
        if (first.type === 'p' && second.type !== 'k' && second.type !== 'q') continue;
        const isAbsolute = second.type === 'k';
        const bonus = (isAbsolute ? 4 : 0) + (piece.color === turn ? 2 : 0);
        pins.push({
          priority: 74 + bonus,
          motif: {
            id: 'pin',
            label: `Pin on ${first.square}`,
            category: 'tactic',
            squares: [piece.square, first.square, second.square],
            description: `${colorName(piece.color)} ${PIECE_NAMES[piece.type]} on ${piece.square} pins ${colorName(enemy)} ${PIECE_NAMES[first.type]} on ${first.square} to the ${PIECE_NAMES[second.type]} on ${second.square}.`,
          },
        });
      }

      // Skewer: King, Queen, or Rook in front of a less valuable non-pawn piece
      if (
        (first.type === 'k' || first.type === 'q' || first.type === 'r') &&
        second.type !== 'p' &&
        firstVal > secondVal
      ) {
        const bonus = (first.type === 'k' ? 5 : 2) + (piece.color === turn ? 2 : 0);
        skewers.push({
          priority: 78 + bonus,
          motif: {
            id: 'skewer',
            label: `Skewer on ${first.square}`,
            category: 'tactic',
            squares: [piece.square, first.square, second.square],
            description: `${colorName(piece.color)} ${PIECE_NAMES[piece.type]} on ${piece.square} skewers ${colorName(enemy)} ${PIECE_NAMES[first.type]} on ${first.square} against the ${PIECE_NAMES[second.type]} on ${second.square}.`,
          },
        });
      }
    }
  }

  return { pins, skewers };
}

function detectDiscoveredAttack(
  beforeChess: Chess,
  afterChess: Chess,
  fromSq: Square,
  toSq: Square,
  moverColor: Color
): PrioritizedMotif | null {
  const enemy = oppositeColor(moverColor);
  const [ff, fr] = squareToCoords(fromSq);

  for (const piece of getAllPieces(beforeChess)) {
    if (piece.color !== moverColor || piece.square === fromSq) continue;
    const dirs = sliderDirs(piece.type);
    if (dirs.length === 0) continue;

    const [sf, sr] = squareToCoords(piece.square);
    const dx = ff - sf;
    const dy = fr - sr;
    const stepX = Math.sign(dx);
    const stepY = Math.sign(dy);

    const aligned =
      (dx === 0 && dy !== 0) || (dy === 0 && dx !== 0) || Math.abs(dx) === Math.abs(dy);
    if (!aligned) continue;
    if (!dirs.some(([vx, vy]) => vx === stepX && vy === stepY)) continue;

    // Check unobstructed path from slider -> fromSq
    let f = sf + stepX;
    let r = sr + stepY;
    let blockedBeforeFrom = false;
    while (f !== ff || r !== fr) {
      const sq = coordsToSquare(f, r);
      if (!sq || beforeChess.get(sq)) {
        blockedBeforeFrom = true;
        break;
      }
      f += stepX;
      r += stepY;
    }
    if (blockedBeforeFrom) continue;

    // Continue past fromSq on `afterChess` to find newly uncovered enemy target
    f = ff + stepX;
    r = fr + stepY;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const sq = coordsToSquare(f, r)!;
      const occ = afterChess.get(sq);
      if (occ) {
        if (
          occ.color === enemy &&
          occ.type !== 'p' &&
          afterChess.attackers(sq, moverColor).includes(piece.square)
        ) {
          const isCheck = occ.type === 'k';
          const isValuable =
            isCheck ||
            occ.type === 'q' ||
            occ.type === 'r' ||
            afterChess.attackers(sq, enemy).length === 0;
          if (isValuable) {
            return {
              priority: isCheck ? 86 : 82,
              motif: {
                id: 'discovered_attack',
                label: isCheck ? 'Discovered Check' : `Discovered Attack on ${sq}`,
                category: 'tactic',
                squares: [piece.square, fromSq, toSq, sq],
                description: `Moving from ${fromSq} to ${toSq} uncovers the ${colorName(moverColor)} ${PIECE_NAMES[piece.type]} on ${piece.square} attacking ${colorName(enemy)} ${PIECE_NAMES[occ.type]} on ${sq}.`,
              },
            };
          }
        }
        break;
      }
      f += stepX;
      r += stepY;
    }
  }

  return null;
}

/**
 * Checks if `playedUci` sacrifices >= 2 points of material (directly or by leaving a piece en prise).
 */
export function isMaterialSacrifice(prevFen: string, afterFen: string, playedUci: string): boolean {
  let beforeChess: Chess;
  let afterChess: Chess;
  try {
    beforeChess = new Chess(prevFen);
    afterChess = new Chess(afterFen);
  } catch {
    return false;
  }

  if (playedUci.length < 4) return false;
  const fromSq = playedUci.slice(0, 2) as Square;
  const toSq = playedUci.slice(2, 4) as Square;

  const movedBefore = beforeChess.get(fromSq);
  if (!movedBefore) return false;

  const moverColor = movedBefore.color;

  const capturedBefore = beforeChess.get(toSq);
  const capturedVal = capturedBefore ? PIECE_VALUES[capturedBefore.type] : 0;
  const movedAfter = afterChess.get(toSq);
  if (!movedAfter) return false;
  const movedVal = PIECE_VALUES[movedAfter.type];

  // Check legal captures by opponent on `toSq`
  const opponentMoves = afterChess.moves({ verbose: true });
  const capturesOnTo = opponentMoves.filter((m) => m.to === toSq);

  if (capturesOnTo.length > 0 && movedVal >= 3) {
    const moverDefenders = afterChess.attackers(toSq, moverColor);
    const minAttackerVal = Math.min(...capturesOnTo.map((m) => PIECE_VALUES[m.piece]));

    // Case 1: Undefended piece worth >= capturedVal + 2 (e.g. Bxh7+, Qxf7+, Rxe6)
    if (moverDefenders.length === 0 && movedVal - capturedVal >= 2) {
      return true;
    }

    // Case 2: Defended piece attacked by a cheaper piece, netting >= 2 pts loss even after recapture
    // e.g. Knight (3) moves to empty square (0) attacked by pawn (1): 3 - 1 - 0 = 2
    // or Rook (5) takes Knight (3) recaptured by pawn (1) — wait if recaptured by pawn on empty/recapturable:
    // if mover can't recapture with equal gain:
    if (movedVal - minAttackerVal - capturedVal >= 2) {
      return true;
    }

    // Case 3: Exchange/Queen sacrifice capture recaptured by any piece when mover has no further recapture
    // (already covered by Case 1 when undefended; if defended, e.g. Rook takes Bishop defended by pawn)
    if (movedVal - capturedVal >= 2 && minAttackerVal <= capturedVal) {
      return true;
    }
  }

  // Case 4: Counter-attack sacrifice leaving another friendly piece (>= 3 pts) newly en prise for >= 2 pts
  for (const piece of getAllPieces(afterChess)) {
    if (piece.color !== moverColor || piece.square === toSq || piece.type === 'p' || piece.type === 'k') {
      continue;
    }
    const pieceVal = PIECE_VALUES[piece.type];
    const capturesHere = opponentMoves.filter((m) => m.to === piece.square);
    if (capturesHere.length === 0) continue;

    const defenders = afterChess.attackers(piece.square, moverColor);
    const minAtt = Math.min(...capturesHere.map((m) => PIECE_VALUES[m.piece]));
    const netLoss = defenders.length === 0 ? pieceVal - capturedVal : pieceVal - minAtt - capturedVal;
    if (netLoss >= 2) {
      return true;
    }
  }

  return false;
}

/**
 * Analyzes a chess position using pure chess.js inspection to produce grounded tactical,
 * threat, and positional motifs with exact involved squares for board highlighting.
 */
export function analyzePositionInsights(
  fen: string,
  bestMoveUci?: string,
  pvUci?: string[]
): PositionInsights {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return { phase: 'middlegame', motifs: [], positionalSummary: [], hangingPieces: [] };
  }

  const phase = detectGamePhase(fen);
  const turn = chess.turn();
  const enemy = oppositeColor(turn);
  const candidates: PrioritizedMotif[] = [];
  const positionalSummary: string[] = [`Phase: ${phase}`];
  const hangingPieces: string[] = [];

  const allPieces = getAllPieces(chess);

  // Try applying bestMoveUci if valid
  let afterBestChess: Chess | null = null;
  let bestPlayed: { from: Square; to: Square; san: string; piece: PieceSymbol } | null = null;
  const candidateBestUci = bestMoveUci ?? pvUci?.[0];
  if (candidateBestUci && candidateBestUci.length >= 4) {
    try {
      const clone = new Chess(fen);
      const moved = clone.move(candidateBestUci);
      afterBestChess = clone;
      bestPlayed = { from: moved.from, to: moved.to, san: moved.san, piece: moved.piece };
    } catch {
      afterBestChess = null;
      bestPlayed = null;
    }
  }

  // 1. Mate threat (via best move, PV, immediate mate-in-1, or opponent null-move mate-in-1)
  let foundMate = false;
  if (afterBestChess && bestPlayed && afterBestChess.isCheckmate()) {
    const enemyKing = afterBestChess.findPiece({ type: 'k', color: enemy })[0];
    candidates.push({
      priority: 100,
      motif: {
        id: 'mate_threat',
        label: `Mate: ${bestPlayed.san}`,
        category: 'threat',
        squares: enemyKing ? [bestPlayed.from, bestPlayed.to, enemyKing] : [bestPlayed.from, bestPlayed.to],
        description: `${bestPlayed.san} delivers immediate checkmate.`,
      },
    });
    foundMate = true;
  } else if (pvUci && pvUci.length > 0) {
    try {
      const pvChess = new Chess(fen);
      const maxPlies = Math.min(pvUci.length, 6);
      for (let i = 0; i < maxPlies; i++) {
        const m = pvChess.move(pvUci[i]);
        if (pvChess.isCheckmate()) {
          const matedColor = pvChess.turn();
          const kingSq = pvChess.findPiece({ type: 'k', color: matedColor })[0];
          const movesToMate = Math.ceil((i + 1) / 2);
          candidates.push({
            priority: 98,
            motif: {
              id: 'mate_threat',
              label: `Mate in ${movesToMate}`,
              category: 'threat',
              squares: kingSq ? [m.from, m.to, kingSq] : [m.from, m.to],
              description: `${colorName(oppositeColor(matedColor))} has a forced checkmate in ${movesToMate} starting with ${bestPlayed?.san ?? m.san}.`,
            },
          });
          foundMate = true;
          break;
        }
      }
    } catch {
      // Ignore partial PV
    }
  }

  if (!foundMate) {
    // Check immediate mate-in-1 for side to move
    for (const m of chess.moves({ verbose: true })) {
      if (m.san.endsWith('#')) {
        const enemyKing = chess.findPiece({ type: 'k', color: enemy })[0];
        candidates.push({
          priority: 99,
          motif: {
            id: 'mate_threat',
            label: `Mate: ${m.san}`,
            category: 'threat',
            squares: enemyKing ? [m.from, m.to, enemyKing] : [m.from, m.to],
            description: `${colorName(turn)} can deliver checkmate in one with ${m.san}.`,
          },
        });
        foundMate = true;
        break;
      }
    }
  }

  // Check opponent's immediate mate-in-1 threat (null move)
  const flippedFen = flipFenTurnForNullMove(fen);
  if (flippedFen) {
    try {
      const oppChess = new Chess(flippedFen);
      for (const m of oppChess.moves({ verbose: true })) {
        if (m.san.endsWith('#')) {
          const ownKing = chess.findPiece({ type: 'k', color: turn })[0];
          candidates.push({
            priority: 96,
            motif: {
              id: 'mate_threat',
              label: `Threat: ${m.san}`,
              category: 'threat',
              squares: ownKing ? [m.from, m.to, ownKing] : [m.from, m.to],
              description: `${colorName(enemy)} threatens immediate checkmate with ${m.san}.`,
            },
          });
          break;
        }
      }
    } catch {
      // ignore
    }
  }

  // 2. Back-rank weakness / threat
  for (const kingColor of ['w', 'b'] as const) {
    const oppColor = oppositeColor(kingColor);
    const hasHeavy = allPieces.some(
      (p) => p.color === oppColor && (p.type === 'r' || p.type === 'q')
    );
    if (!hasHeavy) continue;

    const kingSq = chess.findPiece({ type: 'k', color: kingColor })[0];
    if (!kingSq) continue;
    const [kf, kr] = squareToCoords(kingSq);
    const backRank = kingColor === 'w' ? 0 : 7;
    const shieldRank = kingColor === 'w' ? 1 : 6;
    if (kr !== backRank) continue;

    const escapeSquares: Square[] = [];
    const blockerPawns: Square[] = [];
    for (let df = -1; df <= 1; df++) {
      const sq = coordsToSquare(kf + df, shieldRank);
      if (!sq) continue;
      escapeSquares.push(sq);
      const occ = chess.get(sq);
      if (occ && occ.color === kingColor && occ.type === 'p') {
        blockerPawns.push(sq);
      }
    }

    const trappedByPawns =
      blockerPawns.length >= 2 && blockerPawns.length === escapeSquares.length;

    const bestExploitsBackRank =
      Boolean(
        afterBestChess &&
          bestPlayed &&
          kingColor === enemy &&
          squareToCoords(bestPlayed.to)[1] === backRank &&
          afterBestChess.isCheck() &&
          (bestPlayed.piece === 'r' || bestPlayed.piece === 'q')
      );

    if (bestExploitsBackRank && bestPlayed) {
      candidates.push({
        priority: 94,
        motif: {
          id: 'back_rank',
          label: `Back-Rank Strike (${bestPlayed.san})`,
          category: 'tactic',
          squares: [bestPlayed.from, bestPlayed.to, kingSq],
          description: `${bestPlayed.san} exploits the vulnerable ${colorName(kingColor)} back rank on ${kingSq}.`,
        },
      });
    } else if (trappedByPawns) {
      candidates.push({
        priority: kingColor === turn ? 90 : 84,
        motif: {
          id: 'back_rank',
          label: `${colorName(kingColor)} Back-Rank Weakness`,
          category: 'threat',
          squares: [kingSq, ...blockerPawns],
          description: `${colorName(kingColor)} king on ${kingSq} is trapped behind pawns on ${blockerPawns.join(', ')} with enemy heavy pieces on the board.`,
        },
      });
    }
  }

  // 3. Sacrifice (from bestMoveUci)
  if (afterBestChess && bestPlayed && candidateBestUci) {
    if (isMaterialSacrifice(fen, afterBestChess.fen(), candidateBestUci)) {
      candidates.push({
        priority: 88,
        motif: {
          id: 'sacrifice',
          label: `Sacrifice (${bestPlayed.san})`,
          category: 'tactic',
          squares: [bestPlayed.from, bestPlayed.to],
          description: `${bestPlayed.san} offers a tactical material sacrifice on ${bestPlayed.to}.`,
        },
      });
    }
  }

  // 4. Fork (from bestMoveUci, active on board, or forcing legal fork if no bestMoveUci)
  let foundFork = false;
  if (afterBestChess && bestPlayed) {
    const movedPieceAfter = afterBestChess.get(bestPlayed.to);
    if (movedPieceAfter) {
      const forked = isForkFromSquare(afterBestChess, bestPlayed.to, movedPieceAfter.type, turn);
      if (forked.length >= 2) {
        const targetList = forked.map((t) => `${PIECE_NAMES[t.type]} on ${t.square}`).join(' and ');
        candidates.push({
          priority: 87,
          motif: {
            id: 'fork',
            label: `${PIECE_NAMES[movedPieceAfter.type]} Fork on ${bestPlayed.to}`,
            category: 'tactic',
            squares: [bestPlayed.from, bestPlayed.to, ...forked.map((t) => t.square)],
            description: `${bestPlayed.san} forks the ${targetList}.`,
          },
        });
        foundFork = true;
      }
    }
  }

  if (!foundFork) {
    // Active fork already present on the board
    for (const piece of allPieces) {
      const forked = isForkFromSquare(chess, piece.square, piece.type, piece.color);
      if (forked.length >= 2) {
        const targetList = forked.map((t) => `${PIECE_NAMES[t.type]} on ${t.square}`).join(' and ');
        candidates.push({
          priority: piece.color === turn ? 85 : 83,
          motif: {
            id: 'fork',
            label: `${PIECE_NAMES[piece.type]} Fork on ${piece.square}`,
            category: 'tactic',
            squares: [piece.square, ...forked.map((t) => t.square)],
            description: `${colorName(piece.color)} ${PIECE_NAMES[piece.type]} on ${piece.square} forks the ${targetList}.`,
          },
        });
        foundFork = true;
        break;
      }
    }
  }

  if (!foundFork && !candidateBestUci) {
    // Look for a safe forcing fork available right now
    for (const m of chess.moves({ verbose: true })) {
      if (m.piece !== 'n' && m.piece !== 'p' && m.piece !== 'q') continue;
      const clone = new Chess(fen);
      clone.move(m);
      const movedPiece = clone.get(m.to);
      if (!movedPiece) continue;
      const forked = isForkFromSquare(clone, m.to, movedPiece.type, turn);
      if (forked.length >= 2) {
        const enemyAttackers = clone.attackers(m.to, enemy);
        const safeFromPawn = !enemyAttackers.some((sq) => clone.get(sq)?.type === 'p');
        const givesCheck = clone.isCheck();
        if (safeFromPawn && (givesCheck || enemyAttackers.length === 0)) {
          const targetList = forked.map((t) => `${PIECE_NAMES[t.type]} on ${t.square}`).join(' and ');
          candidates.push({
            priority: 84,
            motif: {
              id: 'fork',
              label: `Fork Idea (${m.san})`,
              category: 'tactic',
              squares: [m.from, m.to, ...forked.map((t) => t.square)],
              description: `${m.san} forks the ${targetList}.`,
            },
          });
          break;
        }
      }
    }
  }

  // 5. Discovered attack (from bestMoveUci)
  if (afterBestChess && bestPlayed) {
    const discovered = detectDiscoveredAttack(chess, afterBestChess, bestPlayed.from, bestPlayed.to, turn);
    if (discovered) {
      candidates.push(discovered);
    }
  }

  // 6 & 7. Pins and Skewers (current position + created by bestMoveUci)
  const boardTactics = detectPinsAndSkewers(chess);
  candidates.push(...boardTactics.skewers, ...boardTactics.pins);

  if (afterBestChess && bestPlayed) {
    const afterTactics = detectPinsAndSkewers(afterBestChess, bestPlayed.to);
    for (const s of afterTactics.skewers) {
      candidates.push({ priority: s.priority + 3, motif: s.motif });
    }
    for (const p of afterTactics.pins) {
      candidates.push({ priority: p.priority + 3, motif: p.motif });
    }
  }

  // 8. Hanging pieces
  const hangingCandidates: Array<{ priority: number; motif: ChessMotif; label: string }> = [];
  for (const piece of allPieces) {
    if (piece.type === 'p' || piece.type === 'k') continue;
    const opp = oppositeColor(piece.color);
    const attackers = chess.attackers(piece.square, opp);
    if (attackers.length === 0) continue;

    const defenders = chess.attackers(piece.square, piece.color);
    const pieceVal = PIECE_VALUES[piece.type];
    const minAttackerVal = Math.min(
      ...attackers.map((sq) => {
        const att = chess.get(sq);
        return att ? PIECE_VALUES[att.type] : 100;
      })
    );

    const undefended = defenders.length === 0;
    const attackedByCheaper = minAttackerVal < pieceVal;
    if (!undefended && !attackedByCheaper) continue;

    const pieceLabel = `${colorName(piece.color)} ${PIECE_NAMES[piece.type]} on ${piece.square}`;
    hangingPieces.push(pieceLabel);

    const isEnemyHanging = piece.color === enemy;
    hangingCandidates.push({
      priority: (isEnemyHanging ? 72 : 70) + Math.min(6, Math.floor(pieceVal / 2)),
      label: pieceLabel,
      motif: {
        id: 'hanging_piece',
        label: undefended
          ? `Hanging ${PIECE_NAMES[piece.type]} (${piece.square})`
          : `Attacked ${PIECE_NAMES[piece.type]} (${piece.square})`,
        category: isEnemyHanging ? 'tactic' : 'threat',
        squares: [piece.square, ...attackers.slice(0, 2)],
        description: undefended
          ? `${pieceLabel} is undefended and attacked from ${attackers.join(', ')}.`
          : `${pieceLabel} is attacked by a lower-value piece from ${attackers.join(', ')}.`,
      },
    });
  }

  hangingCandidates.sort((a, b) => b.priority - a.priority);
  for (const h of hangingCandidates.slice(0, 2)) {
    candidates.push({ priority: h.priority, motif: h.motif });
  }

  // 9. King safety (only when not endgame and opponent has active attacking material)
  if (phase !== 'endgame') {
    for (const kingColor of ['w', 'b'] as const) {
      const opp = oppositeColor(kingColor);
      const oppMat = allPieces
        .filter((p) => p.color === opp && p.type !== 'p' && p.type !== 'k')
        .reduce((sum, p) => sum + PIECE_VALUES[p.type], 0);
      const oppHasQueen = allPieces.some((p) => p.color === opp && p.type === 'q');
      if (!oppHasQueen && oppMat < 10) continue;

      const kingSq = chess.findPiece({ type: 'k', color: kingColor })[0];
      if (!kingSq) continue;
      const [kf, kr] = squareToCoords(kingSq);
      const backRank = kingColor === 'w' ? 0 : 7;
      const shieldRank = kingColor === 'w' ? 1 : 6;
      const shieldRank2 = kingColor === 'w' ? 2 : 5;

      // Castled king missing pawn shelter
      if (kr === backRank && (kf <= 2 || kf >= 5)) {
        let shelterCount = 0;
        for (let df = -1; df <= 1; df++) {
          const sq1 = coordsToSquare(kf + df, shieldRank);
          const sq2 = coordsToSquare(kf + df, shieldRank2);
          const p1 = sq1 ? chess.get(sq1) : null;
          const p2 = sq2 ? chess.get(sq2) : null;
          if ((p1 && p1.color === kingColor && p1.type === 'p') || (p2 && p2.color === kingColor && p2.type === 'p')) {
            shelterCount++;
          }
        }
        if (shelterCount <= 1) {
          const desc = `${colorName(kingColor)} king on ${kingSq} has a weakened pawn shield.`;
          positionalSummary.push(desc);
          candidates.push({
            priority: 58,
            motif: {
              id: 'king_safety',
              label: `${colorName(kingColor)} King Exposed`,
              category: 'positional',
              squares: [kingSq],
              description: desc,
            },
          });
        }
      } else if (kr === backRank && (kf === 3 || kf === 4) && chess.moveNumber() >= 8) {
        // Uncastled king stuck in center with open/semi-open center file
        const centerFilePawns = allPieces.filter(
          (p) => p.type === 'p' && p.color === kingColor && (squareToCoords(p.square)[0] === kf)
        );
        if (centerFilePawns.length === 0) {
          const desc = `${colorName(kingColor)} king on ${kingSq} remains uncastled in an open center.`;
          positionalSummary.push(desc);
          candidates.push({
            priority: 57,
            motif: {
              id: 'king_safety',
              label: `${colorName(kingColor)} King in Center`,
              category: 'positional',
              squares: [kingSq],
              description: desc,
            },
          });
        }
      }
    }
  }

  // Pawn structure helpers
  const pawnsByColor: Record<Color, Array<{ square: Square; file: number; rank: number }>> = {
    w: [],
    b: [],
  };
  for (const p of allPieces) {
    if (p.type === 'p') {
      const [file, rank] = squareToCoords(p.square);
      pawnsByColor[p.color].push({ square: p.square, file, rank });
    }
  }

  // 10. Outpost (Knight on ranks 4-6 for White / 3-5 for Black, supported by own pawn, safe from enemy pawns)
  for (const piece of allPieces) {
    if (piece.type !== 'n') continue;
    const [pf, pr] = squareToCoords(piece.square);
    const inOutpostZone = piece.color === 'w' ? pr >= 3 && pr <= 5 : pr >= 2 && pr <= 4;
    if (!inOutpostZone) continue;

    const supportRank = piece.color === 'w' ? pr - 1 : pr + 1;
    const supportingPawns: Square[] = [];
    for (const df of [-1, 1]) {
      const sq = coordsToSquare(pf + df, supportRank);
      if (!sq) continue;
      const occ = chess.get(sq);
      if (occ && occ.color === piece.color && occ.type === 'p') {
        supportingPawns.push(sq);
      }
    }
    if (supportingPawns.length === 0) continue;

    const opp = oppositeColor(piece.color);
    const enemyCanChase = pawnsByColor[opp].some((ep) => {
      if (Math.abs(ep.file - pf) !== 1) return false;
      return piece.color === 'w' ? ep.rank > pr : ep.rank < pr;
    });
    if (enemyCanChase) continue;

    const desc = `${colorName(piece.color)} Knight on ${piece.square} occupies an outpost supported by ${supportingPawns.join(', ')}.`;
    positionalSummary.push(desc);
    candidates.push({
      priority: 54,
      motif: {
        id: 'outpost',
        label: `Outpost on ${piece.square}`,
        category: 'positional',
        squares: [piece.square, ...supportingPawns],
        description: desc,
      },
    });
  }

  // 11. Passed pawns
  for (const color of ['w', 'b'] as const) {
    const opp = oppositeColor(color);
    for (const pawn of pawnsByColor[color]) {
      const isPassed = !pawnsByColor[opp].some((ep) => {
        if (Math.abs(ep.file - pawn.file) > 1) return false;
        return color === 'w' ? ep.rank > pawn.rank : ep.rank < pawn.rank;
      });
      if (!isPassed) continue;

      const advancement = color === 'w' ? pawn.rank : 7 - pawn.rank;
      const desc = `${colorName(color)} has a passed pawn on ${pawn.square}.`;
      positionalSummary.push(desc);
      candidates.push({
        priority: 50 + advancement,
        motif: {
          id: 'passed_pawn',
          label: `Passed Pawn (${pawn.square})`,
          category: 'positional',
          squares: [pawn.square],
          description: desc,
        },
      });
    }
  }

  // 12. Open file controlled by a Rook or Queen
  for (let f = 0; f < 8; f++) {
    const hasAnyPawn =
      pawnsByColor.w.some((p) => p.file === f) || pawnsByColor.b.some((p) => p.file === f);
    if (hasAnyPawn) continue;

    const heavyOnFile = allPieces.filter(
      (p) => (p.type === 'r' || p.type === 'q') && squareToCoords(p.square)[0] === f
    );
    if (heavyOnFile.length === 0) continue;

    const fileLetter = FILES[f];
    const owner = heavyOnFile[0].color;
    const ownerSquares = heavyOnFile.filter((p) => p.color === owner).map((p) => p.square);
    const desc = `${colorName(owner)} controls the open ${fileLetter}-file (${ownerSquares.join(', ')}).`;
    positionalSummary.push(desc);
    candidates.push({
      priority: 46,
      motif: {
        id: 'open_file',
        label: `Open ${fileLetter}-File`,
        category: 'positional',
        squares: ownerSquares,
        description: desc,
      },
    });
  }

  // 13. Bishop pair
  const whiteBishops = allPieces.filter((p) => p.color === 'w' && p.type === 'b');
  const blackBishops = allPieces.filter((p) => p.color === 'b' && p.type === 'b');
  if (whiteBishops.length >= 2 && blackBishops.length < 2) {
    const sqs = whiteBishops.map((b) => b.square);
    const desc = `White holds the bishop pair (${sqs.join(', ')}).`;
    positionalSummary.push(desc);
    candidates.push({
      priority: 42,
      motif: {
        id: 'bishop_pair',
        label: 'White Bishop Pair',
        category: 'positional',
        squares: sqs,
        description: desc,
      },
    });
  } else if (blackBishops.length >= 2 && whiteBishops.length < 2) {
    const sqs = blackBishops.map((b) => b.square);
    const desc = `Black holds the bishop pair (${sqs.join(', ')}).`;
    positionalSummary.push(desc);
    candidates.push({
      priority: 42,
      motif: {
        id: 'bishop_pair',
        label: 'Black Bishop Pair',
        category: 'positional',
        squares: sqs,
        description: desc,
      },
    });
  }

  // 14. Isolated pawns
  for (const color of ['w', 'b'] as const) {
    const ownPawns = pawnsByColor[color];
    const isolated = ownPawns.filter(
      (pawn) => !ownPawns.some((other) => Math.abs(other.file - pawn.file) === 1)
    );
    if (isolated.length === 0) continue;

    // Prefer central isolated pawns (c-f files) or first isolated pawn
    const primary = isolated.find((p) => p.file >= 2 && p.file <= 5) ?? isolated[0];
    const sqs = isolated.map((p) => p.square);
    const desc = `${colorName(color)} has ${isolated.length === 1 ? `an isolated pawn on ${primary.square}` : `isolated pawns on ${sqs.join(', ')}`}.`;
    positionalSummary.push(desc);
    candidates.push({
      priority: primary.file === 3 ? 38 : 35,
      motif: {
        id: 'isolated_pawn',
        label: `Isolated Pawn (${primary.square})`,
        category: 'positional',
        squares: sqs,
        description: desc,
      },
    });
  }

  // 15. Doubled pawns
  for (const color of ['w', 'b'] as const) {
    const byFile = new Map<number, Square[]>();
    for (const pawn of pawnsByColor[color]) {
      const list = byFile.get(pawn.file) ?? [];
      list.push(pawn.square);
      byFile.set(pawn.file, list);
    }
    for (const [file, sqs] of byFile.entries()) {
      if (sqs.length < 2) continue;
      const desc = `${colorName(color)} has doubled pawns on the ${FILES[file]}-file (${sqs.join(', ')}).`;
      positionalSummary.push(desc);
      candidates.push({
        priority: 32,
        motif: {
          id: 'doubled_pawn',
          label: `Doubled ${FILES[file]}-Pawns`,
          category: 'positional',
          squares: sqs,
          description: desc,
        },
      });
      break;
    }
  }

  // Sort by priority descending, deduplicate by (id, primarySquare), cap at 6
  candidates.sort((a, b) => b.priority - a.priority);
  const seen = new Set<string>();
  const motifs: ChessMotif[] = [];

  for (const item of candidates) {
    const key = `${item.motif.id}:${item.motif.squares[0] ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    motifs.push(item.motif);
    if (motifs.length >= 6) break;
  }

  return {
    phase,
    motifs,
    positionalSummary: positionalSummary.slice(0, 6),
    hangingPieces,
  };
}

function scoreToMoverCp(score: WhiteScore, moverIsWhite: boolean): number {
  if (score.mate !== undefined) {
    const sign = score.mate > 0 ? 1 : -1;
    return (moverIsWhite ? sign : -sign) * 10000;
  }
  const cp = score.cp ?? 0;
  return moverIsWhite ? cp : -cp;
}

/**
 * Classifies a played move into the 9-tier grading system using eval delta, MultiPV gap,
 * book status, and sacrifice detection.
 */
export function classifyMoveGrade(input: MoveClassificationInput): Grade {
  const moverIsWhite = input.prevFen.split(' ')[1] === 'w';
  const beforeWhite = whiteShare(input.beforeScore);
  const afterWhite = whiteShare(input.afterScore);
  const beforeShare = moverIsWhite ? beforeWhite : 1 - beforeWhite;
  const afterShare = moverIsWhite ? afterWhite : 1 - afterWhite;
  const lost = winShareLost(input.prevFen, input.beforeScore, input.afterScore);
  const playedBest = Boolean(
    input.bestUci && input.playedUci.toLowerCase() === input.bestUci.toLowerCase()
  );

  // 1. Book move
  if (input.isBookMove && lost < 0.08) {
    return 'book';
  }

  // MultiPV #1 - #2 gap calculations when secondBestScore is available
  let pvGapCp = 0;
  let uniqueWin = false;
  let onlySavingMove = false;
  let secondShare = 0;

  if (input.secondBestScore !== undefined) {
    const bestCp = scoreToMoverCp(input.beforeScore, moverIsWhite);
    const secondCp = scoreToMoverCp(input.secondBestScore, moverIsWhite);
    pvGapCp = bestCp - secondCp;

    const secondWhite = whiteShare(input.secondBestScore);
    secondShare = moverIsWhite ? secondWhite : 1 - secondWhite;
    uniqueWin = beforeShare >= 0.72 && secondShare < 0.55;
    onlySavingMove = beforeShare >= 0.45 && secondShare <= 0.28;
  }

  // 2. Brilliant move
  if (
    (playedBest || lost < 0.02) &&
    input.secondBestScore !== undefined &&
    afterShare >= 0.65 &&
    beforeShare < 0.92 &&
    (pvGapCp >= 120 || uniqueWin) &&
    isMaterialSacrifice(input.prevFen, input.afterFen, input.playedUci)
  ) {
    return 'brilliant';
  }

  // 3. Great move
  if (
    (playedBest || lost < 0.02) &&
    input.secondBestScore !== undefined &&
    secondShare < 0.85 &&
    (pvGapCp >= 150 || onlySavingMove)
  ) {
    return 'great';
  }

  // 4. Missed Win
  if (beforeShare >= 0.72 && afterShare < 0.60 && lost >= 0.15) {
    return 'missed_win';
  }

  // 5. Standard fallback (best / good / inaccuracy / mistake / blunder)
  return grade(lost, playedBest);
}

/**
 * Summarizes move accuracy split by Opening, Middlegame, and Endgame phases.
 */
export function summarizePhaseAccuracy(
  positions: string[],
  reviews: (MoveReview | undefined)[],
  firstMoveIsBlack = false
): PhaseAccuracySummary {
  const buckets: Record<GamePhase, (MoveReview | undefined)[]> = {
    opening: [],
    middlegame: [],
    endgame: [],
  };

  for (let i = 0; i < reviews.length; i++) {
    const review = reviews[i];
    if (!review) continue;
    const fen = positions[i] ?? positions[positions.length - 1];
    if (!fen) continue;
    const plyIndex = i + (firstMoveIsBlack ? 1 : 0);
    const phase = detectGamePhase(fen, plyIndex);
    buckets[phase].push(review);
  }

  return {
    opening: summarizeReviews(buckets.opening),
    middlegame: summarizeReviews(buckets.middlegame),
    endgame: summarizeReviews(buckets.endgame),
  };
}

const ELO_CURVE: readonly [number, number][] = [
  [0, 400],
  [40, 800],
  [60, 1150],
  [75, 1550],
  [85, 1950],
  [92, 2300],
  [97, 2600],
  [100, 2800],
];

/**
 * Maps game accuracy (0..100) to a reasonable clamped performance Elo estimate (400..2800).
 */
export function estimatePerformanceElo(accuracy: number): number {
  const safe = Number.isFinite(accuracy) ? Math.max(0, Math.min(100, accuracy)) : 50;

  for (let i = 0; i < ELO_CURVE.length - 1; i++) {
    const [x0, y0] = ELO_CURVE[i];
    const [x1, y1] = ELO_CURVE[i + 1];
    if (safe >= x0 && safe <= x1) {
      const t = (safe - x0) / (x1 - x0);
      return Math.max(400, Math.min(2800, Math.round(y0 + t * (y1 - y0))));
    }
  }

  return 2800;
}

const KEY_MOMENT_GRADES = new Set<Grade>([
  'blunder',
  'missed_win',
  'mistake',
  'brilliant',
  'great',
]);

/**
 * Finds move indices (0-based) of key turning points in a reviewed game.
 */
export function findKeyMoments(
  reviews: (MoveReview | undefined)[],
  evals?: WhiteScore[]
): number[] {
  const indices = new Set<number>();

  for (let i = 0; i < reviews.length; i++) {
    const review = reviews[i];
    if (review && KEY_MOMENT_GRADES.has(review.grade)) {
      indices.add(i);
    }
    if (evals && evals[i] && evals[i + 1]) {
      const swing = Math.abs(whiteShare(evals[i + 1]) - whiteShare(evals[i]));
      if (swing >= 0.2) {
        indices.add(i);
      }
    }
  }

  return Array.from(indices).sort((a, b) => a - b);
}
