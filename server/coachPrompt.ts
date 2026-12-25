import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

export type CoachLevel = 'beginner' | 'club' | 'advanced';
export type CoachStyle = 'direct' | 'socratic' | 'encouraging';
export type CoachMode = 'explain' | 'review-move' | 'followup' | 'hint';
export type CoachGamePhase = 'opening' | 'middlegame' | 'endgame';
export type CoachGrade =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'missed_win';

export interface CoachOpening {
  eco?: string;
  name?: string;
}

export interface CoachInsights {
  phase?: CoachGamePhase;
  motifs?: string[];
  positionalFactors?: string[];
  threat?: string;
}

export interface CoachConversationTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface CoachMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CoachRequestBody {
  fen?: string;
  move?: string;
  moveUci?: string;
  evaluation?: string;
  scoreCp?: number;
  scoreMate?: number;
  engineDepth?: number;
  topLines?: Array<{
    rank: number;
    cp?: number;
    mate?: number;
    uci: string[];
    san: string[];
  }>;
  recentMoves?: string[];
  coachLevel?: CoachLevel;
  coachStyle?: CoachStyle;
  mode?: CoachMode;
  playedMove?: string;
  playedGrade?: CoachGrade;
  lostPct?: number;
  opening?: CoachOpening;
  insights?: CoachInsights;
  hintTier?: 1 | 2 | 3;
  question?: string;
  conversation?: CoachConversationTurn[];
}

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

export const VALID_COACH_LEVELS = new Set<CoachLevel>(['beginner', 'club', 'advanced']);
export const VALID_COACH_STYLES = new Set<CoachStyle>(['direct', 'socratic', 'encouraging']);
export const VALID_COACH_MODES = new Set<CoachMode>(['explain', 'review-move', 'followup', 'hint']);
export const VALID_COACH_PHASES = new Set<CoachGamePhase>(['opening', 'middlegame', 'endgame']);
export const VALID_COACH_GRADES = new Set<CoachGrade>([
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
const MAX_OPENING_ECO_LENGTH = 16;
const MAX_OPENING_NAME_LENGTH = 100;
const MAX_INSIGHT_ITEMS = 6;
const MAX_INSIGHT_ITEM_LENGTH = 80;
const MAX_QUESTION_LENGTH = 300;
const MAX_CONVERSATION_TURNS = 6;
const MAX_CONVERSATION_CONTENT_LENGTH = 600;

const colorName = (color: Color) => (color === 'w' ? 'White' : 'Black');

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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

function parseCoachLevel(value: unknown): CoachLevel {
  return typeof value === 'string' && VALID_COACH_LEVELS.has(value as CoachLevel)
    ? (value as CoachLevel)
    : 'club';
}

function parseCoachStyle(value: unknown): CoachStyle {
  return typeof value === 'string' && VALID_COACH_STYLES.has(value as CoachStyle)
    ? (value as CoachStyle)
    : 'direct';
}

function parseCoachMode(value: unknown): CoachMode {
  return typeof value === 'string' && VALID_COACH_MODES.has(value as CoachMode)
    ? (value as CoachMode)
    : 'explain';
}

function parseCoachGrade(value: unknown): CoachGrade | undefined {
  return typeof value === 'string' && VALID_COACH_GRADES.has(value as CoachGrade)
    ? (value as CoachGrade)
    : undefined;
}

function parseCoachPhase(value: unknown): CoachGamePhase | undefined {
  return typeof value === 'string' && VALID_COACH_PHASES.has(value as CoachGamePhase)
    ? (value as CoachGamePhase)
    : undefined;
}

function parseHintTier(value: unknown): 1 | 2 | 3 {
  if (value === 1 || value === 2 || value === 3) return value;
  return 1;
}

function sanitizeInsightList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanText(item, MAX_INSIGHT_ITEM_LENGTH))
    .filter((item) => item.length > 0)
    .slice(0, MAX_INSIGHT_ITEMS);
}

function sanitizeConversation(value: unknown): CoachConversationTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: CoachConversationTurn[] = [];
  for (const entry of value) {
    if (!isPlainObject(entry)) continue;
    const role = entry.role;
    if (role !== 'user' && role !== 'assistant') continue;
    const content = cleanText(entry.content, MAX_CONVERSATION_CONTENT_LENGTH);
    if (!content) continue;
    turns.push({ role, content });
  }
  return turns.slice(-MAX_CONVERSATION_TURNS);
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

function describeMoveVerbs(
  played: ReturnType<Chess['move']>,
  chess: Chess,
  deliveredCheckmate: boolean,
): string {
  const verbs: string[] = [];
  if (played.isKingsideCastle()) verbs.push('castles kingside');
  else if (played.isQueensideCastle()) verbs.push('castles queenside');
  else verbs.push(`moves the ${PIECE_NAMES[played.piece]} from ${played.from} to ${played.to}`);
  if (played.captured) verbs.push(`captures a ${PIECE_NAMES[played.captured]}`);
  if (played.promotion) verbs.push(`promotes to a ${PIECE_NAMES[played.promotion]}`);
  if (deliveredCheckmate) verbs.push('delivers checkmate');
  else if (chess.isCheck()) verbs.push('gives check');
  return verbs.join(', ');
}

/** Facts derived from the FEN and the best move, so the model does not have to read the board itself. */
function describePosition(
  fen: string,
  san: string,
  score: { cp?: number; mate?: number },
  lines: Array<{ rank: number; cp?: number; mate?: number; san: string[] }>,
  playedSan?: string,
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
  facts.push(`The move ${describeMoveVerbs(played, chess, deliveredCheckmate)}.`);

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

  if (playedSan && playedSan !== san) {
    try {
      const altChess = new Chess(fen);
      const playedMoveObj = altChess.move(playedSan);
      const altMate = altChess.isCheckmate();
      facts.push(`Played move (${playedSan}) ${describeMoveVerbs(playedMoveObj, altChess, altMate)}.`);
      const playedExposed = targets(altChess, opponent).filter((target) => !threatenedSet.has(target));
      if (playedExposed.length > 0 && !altMate) {
        facts.push(`After the played move (${playedSan}), the opponent could attack: ${playedExposed.join(', ')}.`);
      }
    } catch {
      // Ignore illegal or mismatched playedMove SAN.
    }
  } else if (playedSan && playedSan === san) {
    facts.push(`The player played the engine's recommended move (${playedSan}).`);
  }

  facts.push(`White pieces: ${whitePieces}`, `Black pieces: ${blackPieces}`);
  return facts;
}

const LEVEL_GUIDANCE: Record<CoachLevel, string> = {
  beginner:
    'Audience: Beginner player. Use plain, everyday English with minimal jargon (if you mention a motif like a fork or pin, explain what it does simply). Focus on one clear, actionable idea such as king safety, undefended pieces, basic development, or a simple capture in 2-3 short sentences.',
  club:
    'Audience: Club player. Explain the main tactical idea, threat, or positional plan clearly, naming pieces and squares and briefly noting the opponent\'s best reply or why alternatives fall short in 3-4 short sentences.',
  advanced:
    'Audience: Advanced player. Be sharp and concrete: highlight forcing lines, structural nuances, initiative, prophylaxis, and the exact reason the runner-up move falls short in 3-4 crisp sentences.',
};

const STYLE_GUIDANCE: Record<CoachStyle, string> = {
  direct: 'Tone: Direct and clear. Get straight to the key chess point with zero filler.',
  socratic:
    'Tone: Socratic. Guide the player\'s understanding by weaving in one crisp guiding question or observation that prompts them to notice the key feature themselves while still delivering a clear, grounded point.',
  encouraging:
    'Tone: Encouraging and supportive. Keep feedback constructive and motivating, framing mistakes as concrete opportunities to improve without flattery or fluff.',
};

const MODE_GUIDANCE: Record<CoachMode, string> = {
  explain:
    'Task: Explain why Stockfish recommends the best move. Lead with the single most important idea (a tactic or forced win, threat created or parried, material gain, king safety, piece activity, pawn structure, or plan).',
  'review-move':
    'Task: Review the move that was played compared to Stockfish\'s best move. If the played move was an inaccuracy, mistake, blunder, or missed win, clearly explain WHY it went wrong (what it allowed or missed) and why the best move is stronger. If the played move was book, best, great, or brilliant, explain what makes it strong.',
  hint:
    'Task: Give a progressive hint that strictly obeys the requested Hint Tier:\n' +
    '- Tier 1: Give ONLY a high-level concept, tactical theme, or piece type/area to examine. NEVER reveal the destination square, exact move, or SAN notation.\n' +
    '- Tier 2: Name the specific piece to move and the target area, file/rank, or concrete plan, but STILL do NOT reveal the exact move or SAN notation.\n' +
    '- Tier 3: Reveal the full concrete best move and explain briefly why it works.',
  followup:
    'Task: Answer the player\'s follow-up question directly and concisely (2-4 short sentences), strictly grounded in the supplied position facts, motifs, and engine lines. If the supplied data does not cover a speculative sideline, say so plainly instead of guessing.',
};

/** Builds a tailored, fact-grounded coaching system prompt for the given level, style, and mode. */
export function buildCoachSystemPrompt(
  level: CoachLevel = 'club',
  style: CoachStyle = 'direct',
  mode: CoachMode = 'explain',
): string {
  const safeLevel = parseCoachLevel(level);
  const safeStyle = parseCoachStyle(style);
  const safeMode = parseCoachMode(mode);

  if (safeLevel === 'club' && safeStyle === 'direct' && safeMode === 'explain') {
    return COACH_SYSTEM_PROMPT;
  }

  const squareRule =
    safeMode === 'hint'
      ? '- On Tier 1 and Tier 2 hints, never reveal the exact move or SAN notation (and on Tier 1, never reveal the destination square); on Tier 3, name pieces and squares clearly.'
      : '- Name pieces and squares (for example "the knight on f3"), not just coordinates.';

  return [
    'You are CarlZen, a chess coach. Stockfish and the supplied analysis have already evaluated the position.',
    '',
    LEVEL_GUIDANCE[safeLevel],
    STYLE_GUIDANCE[safeStyle],
    MODE_GUIDANCE[safeMode],
    '',
    'Rules:',
    '- The engine data, insights, and the "Facts" section are authoritative. Never recalculate the position, never invent tactics, pins, threats or lines that are not in the supplied data. If you are unsure, say less.',
    '- Address the player to move as "you" and the opponent as "your opponent" or by colour.',
    squareRule,
    '- If a mate or a forced material win is in the data, mention it plainly (unless restricted by Hint Tier 1 or 2).',
    '- If the evaluation is close to equal and many moves are about as good, say that the move is a sound choice, not the only one.',
    '- Do not quote raw centipawn numbers or engine jargon ("depth", "PV", "cp"). Describe the evaluation in words like "slightly better", "clearly better" or "winning".',
    '- Write plain text only. No markdown, no bullet points, no preface like "Sure" or "Great question", no reasoning steps, no XML-like tags.',
  ].join('\n');
}

/** Builds the engine-context part of the coach prompt from an untrusted request body. */
export function formatCoachRequest(body: Record<string, unknown> | CoachRequestBody): string {
  const raw = body as Record<string, unknown>;
  const fen = cleanText(raw.fen, MAX_FEN_LENGTH);
  const move = cleanText(raw.move, MAX_MOVE_LENGTH);
  const moveUci = cleanText(raw.moveUci, MAX_UCI_LENGTH);
  const evaluation = cleanText(raw.evaluation, MAX_EVAL_LENGTH);
  const scoreCp = asFiniteNumber(raw.scoreCp);
  const scoreMate = asFiniteNumber(raw.scoreMate);
  const engineDepth = asFiniteNumber(raw.engineDepth);
  const recentMoves = Array.isArray(raw.recentMoves)
    ? raw.recentMoves
        .map((item) => cleanText(item, MAX_MOVE_LENGTH))
        .filter((item) => item.length > 0)
        .slice(-8)
    : [];
  const topLines = Array.isArray(raw.topLines)
    ? raw.topLines
        .filter((line): line is Record<string, unknown> => isPlainObject(line))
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

  const playedMove = cleanText(raw.playedMove, MAX_MOVE_LENGTH);
  const playedGrade = parseCoachGrade(raw.playedGrade);
  const rawLostPct = asFiniteNumber(raw.lostPct);
  const lostPct =
    rawLostPct !== undefined ? Math.min(100, Math.max(0, Math.round(rawLostPct))) : undefined;

  const openingObj = isPlainObject(raw.opening) ? raw.opening : undefined;
  const openingEco = openingObj ? cleanText(openingObj.eco, MAX_OPENING_ECO_LENGTH) : '';
  const openingName = openingObj ? cleanText(openingObj.name, MAX_OPENING_NAME_LENGTH) : '';
  const openingLabel = [openingEco, openingName].filter(Boolean).join(' ');

  const insightsObj = isPlainObject(raw.insights) ? raw.insights : undefined;
  const phase = insightsObj ? parseCoachPhase(insightsObj.phase) : undefined;
  const motifs = insightsObj ? sanitizeInsightList(insightsObj.motifs) : [];
  const positionalFactors = insightsObj ? sanitizeInsightList(insightsObj.positionalFactors) : [];
  const threat = insightsObj ? cleanText(insightsObj.threat, MAX_INSIGHT_ITEM_LENGTH) : '';

  // The top line's score is the best score; fall back to the single score sent with the request.
  const score = { cp: scoreCp ?? topLines[0]?.cp, mate: scoreMate ?? topLines[0]?.mate };
  const facts = fen && move ? describePosition(fen, move, score, topLines, playedMove || undefined) : [];

  const playedGradeLine = playedGrade
    ? `Played move grade: ${playedGrade}${lostPct !== undefined ? ` (${lostPct}% win-chance loss)` : ''}`
    : lostPct !== undefined
      ? `Played move win-chance loss: ${lostPct}%`
      : null;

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
    openingLabel ? `Opening: ${openingLabel}` : null,
    playedMove ? `Played move (SAN): ${playedMove}` : null,
    playedGradeLine,
    phase ? `Game phase: ${phase}` : null,
    motifs.length > 0 ? `Detected motifs: ${motifs.join('; ')}` : null,
    positionalFactors.length > 0 ? `Positional factors: ${positionalFactors.join('; ')}` : null,
    threat ? `Immediate opponent threat: ${threat}` : null,
    facts.length > 0 ? `Facts:\n${facts.join('\n')}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

function buildModeTaskPrompt(
  mode: CoachMode,
  move: string,
  playedMove: string,
  playedGrade: CoachGrade | undefined,
  hintTier: 1 | 2 | 3,
  question: string,
): string {
  switch (mode) {
    case 'review-move':
      if (playedMove && playedMove !== move) {
        return playedGrade
          ? `Review the played move ${playedMove} (graded ${playedGrade}) compared to Stockfish's best move ${move}, and explain why ${move} is better.`
          : `Review the played move ${playedMove} compared to Stockfish's best move ${move}, and explain why ${move} is better.`;
      }
      if (playedMove) {
        return playedGrade
          ? `Explain why the played move ${playedMove} (graded ${playedGrade}) is a strong choice.`
          : `Explain why the played move ${playedMove} is a strong choice.`;
      }
      return 'Review the position and explain why Stockfish recommends this move.';
    case 'hint':
      if (hintTier === 1) {
        return 'Give a Hint Tier 1 nudge for the best move: share only the general concept, motif, or piece type to think about without revealing the destination square or exact move.';
      }
      if (hintTier === 2) {
        return 'Give a Hint Tier 2 nudge for the best move: name the specific piece and the target area or concrete plan without revealing the exact SAN move.';
      }
      return 'Give a Hint Tier 3 reveal: state the exact best move and briefly explain why it works.';
    case 'followup':
      return question
        ? `Answer the player's question about this position: ${question}`
        : 'Answer the player\'s follow-up concisely using the position data.';
    case 'explain':
    default:
      return 'Explain why Stockfish recommends this move.';
  }
}

/** Builds the complete system + context + conversation message list for the coach completion API. */
export function buildCoachMessages(body: Record<string, unknown> | CoachRequestBody): CoachMessage[] {
  const raw = body as Record<string, unknown>;
  const level = parseCoachLevel(raw.coachLevel);
  const style = parseCoachStyle(raw.coachStyle);
  const mode = parseCoachMode(raw.mode);
  const hintTier = parseHintTier(raw.hintTier);
  const move = cleanText(raw.move, MAX_MOVE_LENGTH);
  const playedMove = cleanText(raw.playedMove, MAX_MOVE_LENGTH);
  const playedGrade = parseCoachGrade(raw.playedGrade);
  const question = cleanText(raw.question, MAX_QUESTION_LENGTH);
  const conversation = sanitizeConversation(raw.conversation);

  const systemPrompt = buildCoachSystemPrompt(level, style, mode);
  const promptBody = formatCoachRequest(raw);
  const taskPrompt = buildModeTaskPrompt(mode, move, playedMove, playedGrade, hintTier, question);

  if (conversation.length === 0) {
    return [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `${taskPrompt}\n\n${promptBody}` },
    ];
  }

  const finalUserPrompt =
    mode === 'followup' && question
      ? question
      : question
        ? `${taskPrompt}\n\nPlayer question: ${question}`
        : taskPrompt;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `Position data (authoritative):\n\n${promptBody}` },
    ...conversation,
    { role: 'user', content: finalUserPrompt },
  ];
}
