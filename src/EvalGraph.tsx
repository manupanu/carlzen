import { useMemo, useState } from 'react';
import { FaBolt, FaBookmark, FaChevronLeft, FaChevronRight, FaDownload, FaRedo, FaTimes } from 'react-icons/fa';
import type { PhaseAccuracySummary } from './chessInsights';
import {
  whiteShare,
  type MoveReview,
  type WhiteScore,
  summarizeReviews,
  GRADE_TEXT,
  type Grade,
} from './live/review';

export interface EvalGraphProps {
  moves: string[];
  reviews: (MoveReview | undefined)[];
  evals?: WhiteScore[];
  firstMoveIsBlack?: boolean;
  activeMoveIndex: number;
  onSelectMove: (index: number) => void;
  onAnalyzeGame: () => void;
  isAnalyzingGame: boolean;
  reviewProgress: { current: number; total: number } | null;
  onCancelAnalysis?: () => void;
  phaseSummary?: PhaseAccuracySummary | null;
  estimatedElo?: number | null;
  keyMoments?: number[];
  onJumpKeyMoment?: (direction: 'prev' | 'next') => void;
  retryMistakesCount?: number;
  onStartRetryMistakes?: () => void;
  onSaveMistakesToDeck?: () => void;
  savedMistakesFeedback?: string | null;
  onExportAnnotatedPgn?: () => void;
}

const GRAPH_WIDTH = 300;
const GRAPH_HEIGHT = 70;
const BASELINE_Y = GRAPH_HEIGHT / 2;

const DISPLAY_COUNT_GRADES: readonly Grade[] = [
  'brilliant',
  'great',
  'inaccuracy',
  'mistake',
  'blunder',
  'missed_win',
];

const MARKER_CONFIG: Partial<
  Record<Grade, { fill: string; r: string; stroke?: string; className: string }>
> = {
  brilliant: { fill: '#14b8a6', r: '4', stroke: '#ffffff', className: 'marker-brilliant' },
  great: { fill: '#3b82f6', r: '3.5', stroke: '#ffffff', className: 'marker-great' },
  missed_win: { fill: '#f43f5e', r: '4', stroke: '#ffffff', className: 'marker-missed_win' },
  blunder: { fill: '#ef4444', r: '4', stroke: '#ffffff', className: 'marker-blunder' },
  mistake: { fill: '#f97316', r: '3.5', stroke: '#ffffff', className: 'marker-mistake' },
  inaccuracy: { fill: '#eab308', r: '3', className: 'marker-inaccuracy' },
};

function clampShare(share: number): number {
  return Math.max(0.04, Math.min(0.96, share));
}

function formatScore(score: WhiteScore | undefined): string {
  if (!score) return '';
  if (score.mate !== undefined) {
    return score.mate > 0 ? `M+${score.mate}` : `M${score.mate}`;
  }
  const cp = score.cp ?? 0;
  const val = (cp / 100).toFixed(2);
  return cp > 0 ? `+${val}` : val;
}

export function EvalGraph({
  moves,
  reviews,
  evals = [],
  firstMoveIsBlack = false,
  activeMoveIndex,
  onSelectMove,
  onAnalyzeGame,
  isAnalyzingGame,
  reviewProgress,
  onCancelAnalysis,
  phaseSummary,
  estimatedElo,
  keyMoments,
  onJumpKeyMoment,
  retryMistakesCount,
  onStartRetryMistakes,
  onSaveMistakesToDeck,
  savedMistakesFeedback,
  onExportAnnotatedPgn,
}: EvalGraphProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const hasEvalCurve = evals.length >= 2 && moves.length > 0;

  const points = useMemo(() => {
    const totalMoves = moves.length;
    if (totalMoves === 0 || evals.length < 2) return [];

    const pts: Array<{
      x: number;
      y: number;
      moveIndex: number;
      grade?: Grade;
      san: string;
      share: number;
      evalLabel: string;
    }> = [];

    const startShare = evals[0] ? whiteShare(evals[0]) : 0.5;
    pts.push({
      x: 0,
      y: GRAPH_HEIGHT - clampShare(startShare) * GRAPH_HEIGHT,
      moveIndex: -1,
      san: 'Start',
      share: startShare,
      evalLabel: formatScore(evals[0]),
    });

    const stepX = totalMoves > 1 ? GRAPH_WIDTH / totalMoves : GRAPH_WIDTH;

    for (let i = 0; i < totalMoves; i++) {
      const evalScore = evals[i + 1];
      if (!evalScore) break;
      const share = whiteShare(evalScore);
      const x = Math.min(GRAPH_WIDTH, Math.max(0, (i + 1) * stepX));
      const y = GRAPH_HEIGHT - clampShare(share) * GRAPH_HEIGHT;
      const rev = reviews[i];

      pts.push({
        x,
        y,
        moveIndex: i,
        grade: rev?.grade,
        san: moves[i],
        share,
        evalLabel: formatScore(evalScore),
      });
    }

    return pts;
  }, [moves, evals, reviews]);

  const svgPath = useMemo(() => {
    if (points.length < 2) return '';
    return points.reduce(
      (acc, pt, idx) => `${acc} ${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)},${pt.y.toFixed(1)}`,
      ''
    );
  }, [points]);

  const areaPath = useMemo(() => {
    if (points.length < 2) return '';
    const first = points[0];
    const last = points[points.length - 1];
    return `${svgPath} L ${last.x.toFixed(1)},${BASELINE_Y} L ${first.x.toFixed(1)},${BASELINE_Y} Z`;
  }, [svgPath, points]);

  const gameSummary = useMemo(() => {
    const overall = summarizeReviews(reviews);
    const whiteReviews = reviews.filter((_, idx) => (firstMoveIsBlack ? idx % 2 === 1 : idx % 2 === 0));
    const blackReviews = reviews.filter((_, idx) => (firstMoveIsBlack ? idx % 2 === 0 : idx % 2 === 1));
    return {
      overall,
      white: summarizeReviews(whiteReviews),
      black: summarizeReviews(blackReviews),
    };
  }, [reviews, firstMoveIsBlack]);

  const activePoint = points.find((p) => p.moveIndex === (hoveredIndex ?? activeMoveIndex));
  const progressPct =
    reviewProgress && reviewProgress.total > 0
      ? Math.min(100, Math.max(0, Math.round((reviewProgress.current / reviewProgress.total) * 100)))
      : 0;

  const hasPhaseBreakdown = Boolean(
    phaseSummary && (phaseSummary.opening || phaseSummary.middlegame || phaseSummary.endgame)
  );
  const showEstimatedElo = typeof estimatedElo === 'number' && Number.isFinite(estimatedElo);
  const showKeyMoments = Boolean(keyMoments && keyMoments.length > 0 && onJumpKeyMoment);
  const showRetryButton = Boolean(onStartRetryMistakes && (retryMistakesCount ?? 0) > 0);
  const showSaveDeckButton = Boolean(
    onSaveMistakesToDeck && (retryMistakesCount === undefined || retryMistakesCount > 0)
  );
  const showExportButton = Boolean(onExportAnnotatedPgn);
  const showReviewActions = showRetryButton || showSaveDeckButton || showExportButton;

  return (
    <div className="eval-graph-card">
      <div className="eval-graph-header">
        <div className="eval-graph-title-group">
          <span className="eval-graph-title">Game Evaluation & Review</span>
          {showEstimatedElo && (
            <span className="eval-elo-badge" title="Estimated performance rating">
              Est. Elo {Math.round(estimatedElo!)}
            </span>
          )}
        </div>
        {!isAnalyzingGame ? (
          <button
            type="button"
            className="btn-secondary review-game-btn"
            onClick={onAnalyzeGame}
            disabled={moves.length === 0}
            title="Run Stockfish analysis on the full game"
          >
            <FaBolt /> {gameSummary.overall ? 'Re-analyze' : 'Analyze Game'}
          </button>
        ) : (
          <button
            type="button"
            className="btn-secondary cancel-review-btn"
            onClick={onCancelAnalysis}
            title="Cancel full game analysis"
          >
            <FaTimes /> Cancel
          </button>
        )}
      </div>

      {isAnalyzingGame && reviewProgress && (
        <div className="review-progress-row">
          <div
            className="review-progress-track"
            role="progressbar"
            aria-label="Game review progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
          >
            <div className="review-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
          <span className="review-progress-text">
            Analyzing move {reviewProgress.current} of {reviewProgress.total}…
          </span>
        </div>
      )}

      {hasEvalCurve && points.length > 1 && (
        <div className="eval-svg-container" onMouseLeave={() => setHoveredIndex(null)}>
          <svg
            viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
            className="eval-svg-chart"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="evalAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.25" />
                <stop offset="50%" stopColor="#94a3b8" stopOpacity="0.05" />
                <stop offset="100%" stopColor="#0f172a" stopOpacity="0.3" />
              </linearGradient>
            </defs>

            {/* Baseline 0.0 eval */}
            <line
              x1="0"
              y1={BASELINE_Y}
              x2={GRAPH_WIDTH}
              y2={BASELINE_Y}
              stroke="rgba(255,255,255,0.15)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />

            {/* Filled area */}
            <path d={areaPath} fill="url(#evalAreaGrad)" />

            {/* Evaluation line */}
            <path d={svgPath} fill="none" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" />

            {/* 9-tier grade markers */}
            {points.map((pt) => {
              if (pt.moveIndex === -1 || !pt.grade) return null;
              const marker = MARKER_CONFIG[pt.grade];
              if (!marker) return null;
              return (
                <circle
                  key={pt.moveIndex}
                  cx={pt.x}
                  cy={pt.y}
                  r={marker.r}
                  fill={marker.fill}
                  stroke={marker.stroke}
                  strokeWidth={marker.stroke ? '1' : undefined}
                  className={marker.className}
                />
              );
            })}

            {/* Active move line */}
            {activePoint && (
              <line
                x1={activePoint.x}
                y1={0}
                x2={activePoint.x}
                y2={GRAPH_HEIGHT}
                stroke="#38bdf8"
                strokeWidth="1.5"
              />
            )}
          </svg>

          {/* Transparent non-overlapping click targets for each move */}
          <div className="eval-click-overlay">
            {points.map((pt, idx) => {
              const prevX = idx > 0 ? points[idx - 1].x : 0;
              const nextX = idx < points.length - 1 ? points[idx + 1].x : GRAPH_WIDTH;
              const startX = idx === 0 ? 0 : (prevX + pt.x) / 2;
              const endX = idx === points.length - 1 ? GRAPH_WIDTH : (pt.x + nextX) / 2;
              const leftPct = (startX / GRAPH_WIDTH) * 100;
              const widthPct = ((endX - startX) / GRAPH_WIDTH) * 100;
              const plyIndex = pt.moveIndex + (firstMoveIsBlack ? 1 : 0);
              const moveLabel =
                pt.moveIndex >= 0
                  ? `${Math.floor(plyIndex / 2) + 1}${plyIndex % 2 === 0 ? '.' : '...'} ${pt.san}`
                  : 'Start';
              const titleText = pt.evalLabel ? `${moveLabel} (${pt.evalLabel})` : moveLabel;
              return (
                <button
                  key={pt.moveIndex}
                  type="button"
                  className={`eval-step-target ${pt.moveIndex === activeMoveIndex ? 'active' : ''}`}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  onClick={() => onSelectMove(pt.moveIndex)}
                  onMouseEnter={() => setHoveredIndex(pt.moveIndex)}
                  title={titleText}
                  aria-label={`Jump to move ${pt.moveIndex >= 0 ? pt.san : 'Start'}${pt.evalLabel ? `, eval ${pt.evalLabel}` : ''}`}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Accuracy stats cards */}
      {gameSummary.overall && (
        <div className="accuracy-cards-grid">
          <div className="accuracy-card white-accuracy">
            <div className="accuracy-label">White</div>
            <div className="accuracy-value">
              {gameSummary.white ? `${gameSummary.white.accuracy}%` : '—'}
            </div>
            {gameSummary.white && (
              <div className="accuracy-counts">
                {DISPLAY_COUNT_GRADES.filter((g) => gameSummary.white!.counts[g] > 0).map((g) => (
                  <span key={g} className={`count-tag grade-${g}`}>
                    {gameSummary.white!.counts[g]} {GRADE_TEXT[g]}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="accuracy-card black-accuracy">
            <div className="accuracy-label">Black</div>
            <div className="accuracy-value">
              {gameSummary.black ? `${gameSummary.black.accuracy}%` : '—'}
            </div>
            {gameSummary.black && (
              <div className="accuracy-counts">
                {DISPLAY_COUNT_GRADES.filter((g) => gameSummary.black!.counts[g] > 0).map((g) => (
                  <span key={g} className={`count-tag grade-${g}`}>
                    {gameSummary.black!.counts[g]} {GRADE_TEXT[g]}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Phase Breakdown pills */}
      {hasPhaseBreakdown && phaseSummary && (
        <div className="phase-breakdown-row" role="group" aria-label="Accuracy by game phase">
          {([
            ['opening', 'Opening', phaseSummary.opening],
            ['middlegame', 'Middlegame', phaseSummary.middlegame],
            ['endgame', 'Endgame', phaseSummary.endgame],
          ] as const).map(([key, label, summary]) => (
            <div key={key} className={`phase-pill phase-${key}`}>
              <span className="phase-pill-label">{label}</span>
              <span className="phase-pill-value">
                {summary ? `${summary.accuracy}%` : '—'}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Key Moments navigation */}
      {showKeyMoments && keyMoments && onJumpKeyMoment && (
        <div className="key-moments-bar" role="group" aria-label="Key moments navigation">
          <span className="key-moments-label">
            Key Moments ({keyMoments.length})
          </span>
          <div className="key-moments-actions">
            <button
              type="button"
              className="btn-secondary key-moment-btn"
              onClick={() => onJumpKeyMoment('prev')}
              aria-label="Previous key moment"
              title="Jump to previous turning point ([)"
            >
              <FaChevronLeft /> Prev
            </button>
            <button
              type="button"
              className="btn-secondary key-moment-btn"
              onClick={() => onJumpKeyMoment('next')}
              aria-label="Next key moment"
              title="Jump to next turning point (])"
            >
              Next <FaChevronRight />
            </button>
          </div>
        </div>
      )}

      {/* Review Actions: Retry Mistakes, Save to Deck, Export PGN */}
      {showReviewActions && (
        <div className="eval-review-actions">
          {showRetryButton && onStartRetryMistakes && (
            <button
              type="button"
              className="btn-primary retry-mistakes-btn"
              onClick={onStartRetryMistakes}
            >
              <FaRedo /> Retry Mistakes ({retryMistakesCount})
            </button>
          )}
          <div className="eval-secondary-actions">
            {showSaveDeckButton && onSaveMistakesToDeck && (
              <button
                type="button"
                className="btn-secondary save-deck-btn"
                onClick={onSaveMistakesToDeck}
              >
                <FaBookmark /> Save to Deck
              </button>
            )}
            {showExportButton && onExportAnnotatedPgn && (
              <button
                type="button"
                className="btn-secondary export-pgn-btn"
                onClick={onExportAnnotatedPgn}
                disabled={moves.length === 0}
              >
                <FaDownload /> Export PGN
              </button>
            )}
          </div>
        </div>
      )}

      {savedMistakesFeedback && (
        <p className="saved-mistakes-feedback" role="status" aria-live="polite">
          {savedMistakesFeedback}
        </p>
      )}
    </div>
  );
}
