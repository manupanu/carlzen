import { useMemo, useState } from 'react';
import { FaBolt, FaTimes } from 'react-icons/fa';
import { whiteShare, type MoveReview, type WhiteScore, summarizeGameReviews, GRADE_TEXT, type Grade } from './live/review';

interface EvalGraphProps {
  moves: string[];
  reviews: (MoveReview | undefined)[];
  evals?: WhiteScore[];
  activeMoveIndex: number;
  onSelectMove: (index: number) => void;
  onAnalyzeGame: () => void;
  isAnalyzingGame: boolean;
  reviewProgress: { current: number; total: number } | null;
  onCancelAnalysis?: () => void;
}

const GRAPH_WIDTH = 300;
const GRAPH_HEIGHT = 70;
const BASELINE_Y = GRAPH_HEIGHT / 2;

export function EvalGraph({
  moves,
  reviews,
  evals = [],
  activeMoveIndex,
  onSelectMove,
  onAnalyzeGame,
  isAnalyzingGame,
  reviewProgress,
  onCancelAnalysis,
}: EvalGraphProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const points = useMemo(() => {
    const totalMoves = moves.length;
    if (totalMoves === 0) return [];

    // For each move, calculate share: from evals if available, or reconstruct from reviews
    const pts: Array<{ x: number; y: number; moveIndex: number; grade?: Grade; san: string; share: number }> = [];

    // Add start position (even)
    const startShare = evals[0] ? whiteShare(evals[0]) : 0.5;
    pts.push({
      x: 0,
      y: GRAPH_HEIGHT - startShare * GRAPH_HEIGHT,
      moveIndex: -1,
      san: 'Start',
      share: startShare,
    });

    const stepX = totalMoves > 1 ? GRAPH_WIDTH / totalMoves : GRAPH_WIDTH;

    for (let i = 0; i < totalMoves; i++) {
      const evalScore = evals[i + 1];
      const share = evalScore ? whiteShare(evalScore) : 0.5;
      const x = Math.min(GRAPH_WIDTH, Math.max(0, (i + 1) * stepX));
      const clampedShare = Math.max(0.04, Math.min(0.96, share));
      const y = GRAPH_HEIGHT - clampedShare * GRAPH_HEIGHT;
      const rev = reviews[i];

      pts.push({
        x,
        y,
        moveIndex: i,
        grade: rev?.grade,
        san: moves[i],
        share,
      });
    }

    return pts;
  }, [moves, evals, reviews]);

  const svgPath = useMemo(() => {
    if (points.length < 2) return '';
    return points.reduce((acc, pt, idx) => `${acc} ${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)},${pt.y.toFixed(1)}`, '');
  }, [points]);

  const areaPath = useMemo(() => {
    if (points.length < 2) return '';
    const first = points[0];
    const last = points[points.length - 1];
    return `${svgPath} L ${last.x.toFixed(1)},${BASELINE_Y} L ${first.x.toFixed(1)},${BASELINE_Y} Z`;
  }, [svgPath, points]);

  const gameSummary = useMemo(() => summarizeGameReviews(reviews), [reviews]);

  const activePoint = points.find((p) => p.moveIndex === (hoveredIndex ?? activeMoveIndex));

  return (
    <div className="eval-graph-card">
      <div className="eval-graph-header">
        <span className="eval-graph-title">Game Evaluation & Review</span>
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
          <div className="review-progress-track">
            <div
              className="review-progress-fill"
              style={{
                width: `${Math.round((reviewProgress.current / reviewProgress.total) * 100)}%`,
              }}
            />
          </div>
          <span className="review-progress-text">
            Analyzing move {reviewProgress.current} of {reviewProgress.total}…
          </span>
        </div>
      )}

      {points.length > 1 && (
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

            {/* Blunder / Mistake markers */}
            {points.map((pt) => {
              if (pt.moveIndex === -1) return null;
              if (pt.grade === 'blunder') {
                return (
                  <circle
                    key={pt.moveIndex}
                    cx={pt.x}
                    cy={pt.y}
                    r="4"
                    fill="#ef4444"
                    stroke="#ffffff"
                    strokeWidth="1"
                    className="marker-blunder"
                  />
                );
              }
              if (pt.grade === 'mistake') {
                return (
                  <circle
                    key={pt.moveIndex}
                    cx={pt.x}
                    cy={pt.y}
                    r="3.5"
                    fill="#f97316"
                    stroke="#ffffff"
                    strokeWidth="1"
                    className="marker-mistake"
                  />
                );
              }
              if (pt.grade === 'inaccuracy') {
                return (
                  <circle
                    key={pt.moveIndex}
                    cx={pt.x}
                    cy={pt.y}
                    r="3"
                    fill="#eab308"
                    className="marker-inaccuracy"
                  />
                );
              }
              return null;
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

          {/* Transparent click targets for each move */}
          <div className="eval-click-overlay">
            {points.map((pt) => (
              <button
                key={pt.moveIndex}
                type="button"
                className={`eval-step-target ${pt.moveIndex === activeMoveIndex ? 'active' : ''}`}
                style={{ left: `${(pt.x / GRAPH_WIDTH) * 100}%` }}
                onClick={() => onSelectMove(pt.moveIndex)}
                onMouseEnter={() => setHoveredIndex(pt.moveIndex)}
                aria-label={`Jump to move ${pt.moveIndex >= 0 ? pt.san : 'Start'}`}
              />
            ))}
          </div>
        </div>
      )}

      {/* Accuracy stats cards */}
      {gameSummary.overall && (
        <div className="accuracy-cards-grid">
          <div className="accuracy-card white-accuracy">
            <div className="accuracy-label">White</div>
            <div className="accuracy-value">{gameSummary.white?.accuracy ?? 100}%</div>
            {gameSummary.white && (
              <div className="accuracy-counts">
                {(['inaccuracy', 'mistake', 'blunder'] as Grade[])
                  .filter((g) => gameSummary.white!.counts[g] > 0)
                  .map((g) => (
                    <span key={g} className={`count-tag grade-${g}`}>
                      {gameSummary.white!.counts[g]} {GRADE_TEXT[g]}
                    </span>
                  ))}
              </div>
            )}
          </div>
          <div className="accuracy-card black-accuracy">
            <div className="accuracy-label">Black</div>
            <div className="accuracy-value">{gameSummary.black?.accuracy ?? 100}%</div>
            {gameSummary.black && (
              <div className="accuracy-counts">
                {(['inaccuracy', 'mistake', 'blunder'] as Grade[])
                  .filter((g) => gameSummary.black!.counts[g] > 0)
                  .map((g) => (
                    <span key={g} className={`count-tag grade-${g}`}>
                      {gameSummary.black!.counts[g]} {GRADE_TEXT[g]}
                    </span>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
