import { useEffect, useRef } from 'react';
import { FaChessBoard, FaCog, FaRobot, FaTrash, FaBookOpen } from 'react-icons/fa';
import { CoachPanel } from './CoachPanel';
import { GRADE_TEXT, gradeSymbol, summarizeReviews, type Grade, type MoveReview, type WhiteScore } from './live/review';
import { EvalGraph } from './EvalGraph';
import type { Opening } from './openings';

interface SidebarProps {
  fenInput: string;
  setFenInput: (v: string) => void;
  onReset: () => void;
  onOpenSettings: () => void;
  fenError: string;
  moveHistory: string[];
  activeMoveIndex?: number;
  onSelectMove?: (index: number) => void;
  /** Review of each move in `moveHistory` (same order), where known. */
  moveReviews?: (MoveReview | undefined)[];
  evalScores?: WhiteScore[];
  firstMoveIsBlack?: boolean;
  opening?: Opening | null;
  onAnalyzeGame?: () => void;
  isAnalyzingGame?: boolean;
  reviewProgress?: { current: number; total: number } | null;
  onCancelAnalysis?: () => void;
  engineDepth: number;
  setEngineDepth: (d: number) => void;
  engineElo: number | null;
  setEngineElo: (elo: number | null) => void;
  eloRange: { min: number; max: number };
  aiCoachEnabled: boolean;
  setAiCoachEnabled: (v: boolean) => void;
  coachProps: React.ComponentProps<typeof CoachPanel>;
  /** The Live mode panel, rendered below the board setup. */
  liveSlot?: React.ReactNode;
}

export function Sidebar({
  fenInput,
  setFenInput,
  onReset,
  onOpenSettings,
  fenError,
  moveHistory,
  activeMoveIndex = -1,
  onSelectMove,
  moveReviews = [],
  evalScores = [],
  firstMoveIsBlack = false,
  opening,
  onAnalyzeGame,
  isAnalyzingGame = false,
  reviewProgress = null,
  onCancelAnalysis,
  engineDepth,
  setEngineDepth,
  engineElo,
  setEngineElo,
  eloRange,
  aiCoachEnabled,
  setAiCoachEnabled,
  coachProps,
  liveSlot,
}: SidebarProps) {
  const summary = summarizeReviews(moveReviews);
  const historyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = historyRef.current;
    if (el && activeMoveIndex === moveHistory.length - 1) {
      el.scrollTop = el.scrollHeight;
    }
  }, [moveHistory.length, activeMoveIndex]);

  return (
    <div className="sidebar">
      {/* Header */}
      <div className="header">
        <img src="/favicon.svg" alt="" className="logo" />
        <h1>CarlZen</h1>
        <button className="brand-settings-btn" onClick={onOpenSettings} title="Open settings" aria-label="Open settings">
          <FaCog />
        </button>
      </div>

      {/* AI Coach */}
      <div className="panel-content coach-section">
        <div className="coach-header-row">
          <h3>
            <FaRobot /> Coach
          </h3>
          <label className="toggle-switch">
            <input
              type="checkbox"
              id="ai-coach-toggle"
              name="aiCoachToggle"
              aria-label="Enable AI Coach advice"
              checked={aiCoachEnabled}
              onChange={(e) => setAiCoachEnabled(e.target.checked)}
            />
            <span className="toggle-slider" />
          </label>
        </div>
        <CoachPanel {...coachProps} />
      </div>

      {/* Move History & Game Review */}
      {moveHistory.length > 0 && (
        <div className="panel-content">
          <div className="move-history-header">
            <h3>Move History</h3>
            {onSelectMove && (
              <button
                type="button"
                className={`start-pos-btn ${activeMoveIndex === -1 ? 'active-move' : ''}`}
                onClick={() => onSelectMove(-1)}
                title="Jump to game start"
                aria-label="Jump to start of game"
                aria-current={activeMoveIndex === -1 ? 'step' : undefined}
              >
                Start
              </button>
            )}
          </div>

          {opening && (
            <div className="opening-tag-row" title={`${opening.eco}: ${opening.name}`}>
              <FaBookOpen className="opening-icon" />
              <span className="opening-eco">{opening.eco}</span>
              <span className="opening-name">{opening.name}</span>
            </div>
          )}

          <div className="move-history" ref={historyRef}>
            {Array.from({ length: Math.ceil(moveHistory.length / 2) }, (_, i) => {
              const whiteIndex = i * 2;
              const blackIndex = i * 2 + 1;
              return (
                <div key={i} className="move-pair">
                  <span className="move-number">{i + 1}.</span>
                  <span
                    className={`move-san grade-${moveReviews[whiteIndex]?.grade ?? 'none'} ${activeMoveIndex === whiteIndex ? 'active-move' : ''}`}
                    onClick={() => onSelectMove?.(whiteIndex)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectMove?.(whiteIndex);
                      }
                    }}
                    title={`Jump to ${moveHistory[whiteIndex]}`}
                    aria-label={`Move ${i + 1} White: ${moveHistory[whiteIndex]}`}
                    aria-current={activeMoveIndex === whiteIndex ? 'step' : undefined}
                  >
                    {moveHistory[whiteIndex]}
                    {moveReviews[whiteIndex] && gradeSymbol(moveReviews[whiteIndex]!.grade)}
                  </span>
                  {moveHistory[blackIndex] && (
                    <span
                      className={`move-san grade-${moveReviews[blackIndex]?.grade ?? 'none'} ${activeMoveIndex === blackIndex ? 'active-move' : ''}`}
                      onClick={() => onSelectMove?.(blackIndex)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectMove?.(blackIndex);
                        }
                      }}
                      title={`Jump to ${moveHistory[blackIndex]}`}
                      aria-label={`Move ${i + 1} Black: ${moveHistory[blackIndex]}`}
                      aria-current={activeMoveIndex === blackIndex ? 'step' : undefined}
                    >
                      {moveHistory[blackIndex]}
                      {moveReviews[blackIndex] && gradeSymbol(moveReviews[blackIndex]!.grade)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {summary && (
            <p className="review-summary">
              Accuracy {summary.accuracy}% over {summary.moves} reviewed {summary.moves === 1 ? 'move' : 'moves'}
              {(['inaccuracy', 'mistake', 'blunder'] as Grade[])
                .filter((g) => summary.counts[g] > 0)
                .map((g) => ` · ${summary.counts[g]} ${GRADE_TEXT[g].toLowerCase()}${summary.counts[g] === 1 ? '' : 's'}`)
                .join('')}
            </p>
          )}

          {/* Interactive Evaluation Graph & Review */}
          <EvalGraph
            moves={moveHistory}
            reviews={moveReviews}
            evals={evalScores}
            firstMoveIsBlack={firstMoveIsBlack}
            activeMoveIndex={activeMoveIndex}
            onSelectMove={onSelectMove ?? (() => {})}
            onAnalyzeGame={onAnalyzeGame ?? (() => {})}
            isAnalyzingGame={isAnalyzingGame}
            reviewProgress={reviewProgress}
            onCancelAnalysis={onCancelAnalysis}
          />
        </div>
      )}

      {liveSlot}

      {/* Position & engine */}
      <div className="panel-content">
        <h3>
          <FaChessBoard /> Position
        </h3>
        <div className="input-group">
          <div className="position-row">
            <input
              type="text"
              id="fen-pgn-input"
              name="fenInput"
              placeholder="Paste FEN or PGN here..."
              aria-label="FEN or PGN input"
              value={fenInput}
              onChange={(e) => setFenInput(e.target.value)}
              className="premium-input"
            />
            <button className="btn-secondary reset-btn" onClick={onReset} title="Reset board" aria-label="Reset board">
              <FaTrash /> Reset
            </button>
          </div>
          {fenError && <p className="error-text" role="alert">{fenError}</p>}
        </div>

        <details className="engine-settings">
          <summary>
            Engine settings
            <span className="engine-summary">
              depth {engineDepth} · {engineElo ?? 'full strength'}
            </span>
          </summary>

          {/* Engine depth slider */}
          <div className="depth-control">
            <label className="depth-label" htmlFor="depth-slider">
              Depth
              <span className="depth-value">{engineDepth}</span>
            </label>
            <input
              id="depth-slider"
              name="engineDepth"
              aria-label="Engine Depth"
              type="range"
              min={1}
              max={25}
              value={engineDepth}
              onChange={(e) => setEngineDepth(Number(e.target.value))}
              className="depth-slider"
            />
            <div className="depth-hints">
              <span>Fast</span><span>Strong</span>
            </div>
          </div>

          {/* Playing strength of the suggested move */}
          <div className="depth-control">
            <label className="depth-label" htmlFor="elo-slider">
              Strength (Elo)
              <span className="depth-value">{engineElo ?? 'Max'}</span>
            </label>
            <input
              id="elo-slider"
              name="engineElo"
              aria-label="Engine Strength Elo"
              type="range"
              min={eloRange.min}
              max={eloRange.max + 10}
              step={10}
              value={engineElo ?? eloRange.max + 10}
              onChange={(e) => {
                const value = Number(e.target.value);
                setEngineElo(value > eloRange.max ? null : value);
              }}
              className="depth-slider"
            />
            <div className="depth-hints">
              <span>Casual</span><span>Full strength</span>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
