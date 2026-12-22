import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

export const COACH_SYSTEM_PROMPT = `You are CarlZen, a friendly chess coach. Stockfish has already picked the best move; your job is to explain it to a club player in plain language.

Rules:
- The engine data and the "Facts" section are authoritative. Never recalculate the position, never invent tactics, pins, threats or lines that are not in the supplied data. If you are unsure, say less.
- Address the player to move as "you" and the opponent as "your opponent" or by colour.
- Name pieces and squares (for example "the knight on f3"), not just coordinates.
- Lead with the single most important idea: a tactic or forced win, a threat that is created or parried, a material gain, king safety, piece activity, pawn structure or a plan. Then, if the data supports it, add what the opponent has to do next or why the alternatives are clearly worse.
- If a mate or a forced material win is in the data, say so first and plainly.
- If the evaluation is close to equal and many moves are about as good, say that the move is a sound choice, not the only one.
- Do not quote raw centipawn numbers or engine jargon ("depth", "PV", "cp"). Describe the evaluation in words like "slightly better", "clearly better" or "winning".
- Write 3-4 short sentences of plain text. No markdown, no bullet points, no preface like "Sure" or "Great question", no reasoning steps, no XML-like tags.`;

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const PIECE_VALUES: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const MAX_FEN_LENGTH = 200;
const MAX_MOVE_LENGTH = 20;
const MAX_UCI_LENGTH = 10;
const MAX_EVAL_LENGTH = 64;

const colorName = (color: Color) => (color === 'w' ? 'White' : 'Black');

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Strips ASCII control characters (including newlines), collapses whitespace, and caps length. */
function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  let cleaned = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    cleaned += code < 32 || code === 127 ? ' ' : value[i];
  }
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/** A score in centipawns / mate-in-n from White's perspective, flipped to the side that is to move. */
function fromMoverPerspective(
  score: { cp?: number; mate?: number },
  mover: Color,
): { cp?: number; mate?: number } {
  const sign = mover === 'w' ? 1 : -1;
  return {
    cp: score.cp !== undefined ? score.cp * sign : undefined,
    mate: score.mate !== undefined ? score.mate * sign : undefined,
  };
}

function describeScore({ cp, mate }: { cp?: number; mate?: number }, deliveredCheckmate: boolean): string {
  if (mate !== undefined) {
    if (mate === 0) return deliveredCheckmate ? 'checkmate for the side to move' : 'checkmate';
    return mate > 0 ? `mate in ${mate} for the side to move` : `mate in ${Math.abs(mate)} against the side to move`;
  }
  if (deliveredCheckmate) return 'checkmate for the side to move';
  if (cp === undefined) return 'unknown';
  const pawns = Math.abs(cp) / 100;
  if (pawns < 0.3) return 'roughly equal';
  if (pawns >= 4) return cp > 0 ? 'completely winning' : 'completely lost';
  const size = pawns < 0.9 ? 'slightly' : pawns < 2 ? 'clearly' : 'much';
  return `${size} ${cp > 0 ? 'better' : 'worse'} for the side to move`;
}

/** Opponent pieces the given side attacks that are loose or worth more than the cheapest attacker. */
function targets(chess: Chess, attacker: Color): string[] {
  const victim: Color = attacker === 'w' ? 'b' : 'w';
  const found: string[] = [];
  for (const row of chess.board()) {
    for (const piece of row) {
      if (!piece || piece.color !== victim || piece.type === 'k') continue;
      const attackers = chess.attackers(piece.square, attacker);
      if (attackers.length === 0) continue;
      const cheapest = Math.min(...attackers.map((sq) => PIECE_VALUES[chess.get(sq as Square)!.type]));
      const defended = chess.attackers(piece.square, victim).length > 0;
      if (!defended || cheapest < PIECE_VALUES[piece.type]) {
        found.push(`${PIECE_NAMES[piece.type]} on ${piece.square}${defended ? '' : ' (undefended)'}`);
      }
    }
  }
  return found;
}

function materialBalance(chess: Chess, mover: Color): number {
  let balance = 0;
  for (const row of chess.board()) {
    for (const piece of row) {
      if (!piece) continue;
      balance += (piece.color === mover ? 1 : -1) * PIECE_VALUES[piece.type];
    }
  }
  return balance;
}

function listPieces(chess: Chess, color: Color): string {
  const letters: Record<PieceSymbol, string> = { k: 'K', q: 'Q', r: 'R', b: 'B', n: 'N', p: '' };
  const order: PieceSymbol[] = ['k', 'q', 'r', 'b', 'n', 'p'];
  return chess
    .board()
    .flat()
    .filter((piece) => piece?.color === color)
    .sort((a, b) => order.indexOf(a!.type) - order.indexOf(b!.type))
    .map((piece) => `${letters[piece!.type]}${piece!.square}`)
    .join(' ');
}

/** Facts derived from the FEN and the best move, so the model does not have to read the board itself. */
function describePosition(
  fen: string,
  san: string,
  score: { cp?: number; mate?: number },
  lines: Array<{ rank: number; cp?: number; mate?: number; san: string[] }>,
): string[] {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return [];
  }

  const mover = chess.turn();
  const opponent: Color = mover === 'w' ? 'b' : 'w';
  const facts: string[] = [`${colorName(mover)} is to move.`];

  const balance = materialBalance(chess, mover);
  facts.push(
    balance === 0
      ? 'Material is equal.'
      : `Material: ${colorName(balance > 0 ? mover : opponent)} is ahead by ${Math.abs(balance)} point(s) (pawn=1, minor piece=3, rook=5, queen=9).`,
  );
  if (chess.inCheck()) facts.push(`${colorName(mover)} is currently in check.`);

  const before = new Set(targets(chess, mover));
  const threatened = targets(chess, opponent);
  const threatenedSet = new Set(threatened);
  if (threatened.length > 0) facts.push(`Currently threatened by the opponent: ${threatened.join(', ')}.`);
  const whitePieces = listPieces(chess, 'w');
  const blackPieces = listPieces(chess, 'b');

  let played;
  try {
    played = chess.move(san);
  } catch {
    return facts;
  }

  const deliveredCheckmate = chess.isCheckmate();
  const verbs: string[] = [];
  if (played.isKingsideCastle()) verbs.push('castles kingside');
  else if (played.isQueensideCastle()) verbs.push('castles queenside');
  else verbs.push(`moves the ${PIECE_NAMES[played.piece]} from ${played.from} to ${played.to}`);
  if (played.captured) verbs.push(`captures a ${PIECE_NAMES[played.captured]}`);
  if (played.promotion) verbs.push(`promotes to a ${PIECE_NAMES[played.promotion]}`);
  if (deliveredCheckmate) verbs.push('delivers checkmate');
  else if (chess.isCheck()) verbs.push('gives check');
  facts.push(`The move ${verbs.join(', ')}.`);

  const created = targets(chess, mover).filter((target) => !before.has(target));
  if (created.length > 0) facts.push(`After the move it newly attacks: ${created.join(', ')}.`);

  const newlyExposed = targets(chess, opponent).filter((target) => !threatenedSet.has(target));
  if (newlyExposed.length > 0 && !deliveredCheckmate) {
    facts.push(`After the move the opponent could attack: ${newlyExposed.join(', ')}.`);
  }

  const mine = fromMoverPerspective(score, mover);
  facts.push(`Evaluation for ${colorName(mover)}: ${describeScore(mine, deliveredCheckmate)}.`);

  const best = lines.find((line) => line.san[0] === san);
  if (best && best.san.length > 1) {
    facts.push(`Expected continuation: ${best.san.join(' ')} (the opponent's best reply is ${best.san[1]}).`);
  }

  const alternative = best ? lines.find((line) => line !== best) : undefined;
  if (best && alternative && alternative.san.length > 0) {
    const bestScore = fromMoverPerspective(best, mover);
    const altScore = fromMoverPerspective(alternative, mover);
    if (bestScore.mate !== undefined && bestScore.mate > 0) {
      if (altScore.mate === undefined) {
        facts.push(`The next best move, ${alternative.san[0]}, does not force mate.`);
      } else if (altScore.mate < 0) {
        facts.push(`The next best move, ${alternative.san[0]}, allows a forced mate.`);
      }
    } else if (
      bestScore.mate === undefined &&
      altScore.mate === undefined &&
      bestScore.cp !== undefined &&
      altScore.cp !== undefined
    ) {
      const gap = (bestScore.cp - altScore.cp) / 100;
      if (gap >= 0) {
        facts.push(
          gap >= 0.8
            ? `The next best move, ${alternative.san[0]}, is clearly worse (about ${gap.toFixed(1)} pawns).`
            : `The next best move, ${alternative.san[0]}, is almost as good (within ${Math.max(gap, 0.1).toFixed(1)} pawns).`,
        );
      }
    } else if (bestScore.mate === undefined && altScore.mate !== undefined && altScore.mate < 0) {
      facts.push(`The next best move, ${alternative.san[0]}, allows a forced mate.`);
    }
  }

  facts.push(`White pieces: ${whitePieces}`, `Black pieces: ${blackPieces}`);
  return facts;
}

/** Builds the engine-context part of the coach prompt from an untrusted request body. */
export function formatCoachRequest(body: Record<string, unknown>) {
  const fen = cleanText(body.fen, MAX_FEN_LENGTH);
  const move = cleanText(body.move, MAX_MOVE_LENGTH);
  const moveUci = cleanText(body.moveUci, MAX_UCI_LENGTH);
  const evaluation = cleanText(body.evaluation, MAX_EVAL_LENGTH);
  const scoreCp = asFiniteNumber(body.scoreCp);
  const scoreMate = asFiniteNumber(body.scoreMate);
  const engineDepth = asFiniteNumber(body.engineDepth);
  const recentMoves = Array.isArray(body.recentMoves)
    ? body.recentMoves
        .map((item) => cleanText(item, MAX_MOVE_LENGTH))
        .filter((item) => item.length > 0)
        .slice(-8)
    : [];
  const topLines = Array.isArray(body.topLines)
    ? body.topLines
        .filter((line): line is Record<string, unknown> => typeof line === 'object' && line !== null && !Array.isArray(line))
        .slice(0, 3)
        .map((line, index) => {
          const rank = asFiniteNumber(line.rank);
          return {
            rank: rank !== undefined && Number.isInteger(rank) && rank >= 1 ? rank : index + 1,
            cp: asFiniteNumber(line.cp),
            mate: asFiniteNumber(line.mate),
            uci: Array.isArray(line.uci)
              ? line.uci
                  .map((item) => cleanText(item, MAX_UCI_LENGTH))
                  .filter((item) => item.length > 0)
                  .slice(0, 6)
              : [],
            san: Array.isArray(line.san)
              ? line.san
                  .map((item) => cleanText(item, MAX_MOVE_LENGTH))
                  .filter((item) => item.length > 0)
                  .slice(0, 6)
              : [],
          };
        })
    : [];

  // The top line's score is the best score; fall back to the single score sent with the request.
  const score = { cp: scoreCp ?? topLines[0]?.cp, mate: scoreMate ?? topLines[0]?.mate };
  const facts = fen && move ? describePosition(fen, move, score, topLines) : [];

  return [
    `Position FEN: ${fen}`,
    `Best move (SAN): ${move}`,
    moveUci ? `Best move (UCI): ${moveUci}` : null,
    evaluation ? `Stockfish evaluation: ${evaluation}` : null,
    scoreCp !== undefined ? `Stockfish centipawn score from White's perspective: ${scoreCp}` : null,
    scoreMate !== undefined ? `Stockfish mate score from White's perspective: ${scoreMate}` : null,
    engineDepth !== undefined ? `Engine depth used: ${engineDepth}` : null,
    recentMoves.length > 0 ? `Recent SAN moves: ${recentMoves.join(' ')}` : null,
    topLines.length > 0
      ? `Top Stockfish lines (scores from White's perspective):\n${topLines
          .map((line) => {
            const lineScore =
              line.mate !== undefined ? `mate ${line.mate}` : line.cp !== undefined ? `cp ${line.cp}` : 'no score';
            const san = line.san.length > 0 ? line.san.join(' ') : 'n/a';
            const uci = line.uci.length > 0 ? line.uci.join(' ') : 'n/a';
            return `#${line.rank}: ${lineScore}; SAN: ${san}; UCI: ${uci}`;
          })
          .join('\n')}`
      : null,
    facts.length > 0 ? `Facts:\n${facts.join('\n')}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}
