import { useEffect, useRef, useState } from 'react';
import {
  FaBookOpen,
  FaChessBoard,
  FaCog,
  FaExclamationTriangle,
  FaFileImport,
  FaQuestionCircle,
  FaRobot,
  FaTrash,
  FaVolumeMute,
  FaVolumeUp,
} from 'react-icons/fa';
import { CoachPanel } from './CoachPanel';
import { DrillPanel, type DrillPanelProps } from './DrillPanel';
import { EvalGraph } from './EvalGraph';
import type { PhaseAccuracySummary } from './chessInsights';
import {
  GRADE_TEXT,
  gradeSymbol,
  summarizeReviews,
  type Grade,
  type MoveReview,
  type WhiteScore,
} from './live/review';
import type { Opening } from './openings';
import type { ParsedPgnGame } from './sessions';

export type SidebarTab = 'coach' | 'review' | 'drills' | 'tools';

export interface SidebarProps {
  activeTab?: SidebarTab;
  onTabChange?: (tab: SidebarTab) => void;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  onOpenShortcuts?: () => void;
  onOpenSettings: () => void;
  dueDrillsCount?: number;
  isLiveSharing?: boolean;
  fenInput: string;
  setFenInput: (v: string) => void;
  onImportFenOrPgn?: () => void;
  parsedPgnGames?: ParsedPgnGame[];
  onSelectParsedPgnGames?: (games: ParsedPgnGame[]) => void;
  importFeedback?: string | null;
  onReset: () => void;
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
  phaseSummary?: PhaseAccuracySummary | null;
  estimatedElo?: number | null;
  keyMoments?: number[];
  onJumpKeyMoment?: (direction: 'prev' | 'next') => void;
  retryMistakesCount?: number;
  onStartRetryMistakes?: () => void;
  onSaveMistakesToDeck?: () => void;
  savedMistakesFeedback?: string | null;
  onExportAnnotatedPgn?: () => void;
  engineDepth: number;
  setEngineDepth: (d: number) => void;
  engineElo: number | null;
  setEngineElo: (elo: number | null) => void;
  eloRange: { min: number; max: number };
  showThreat?: boolean;
  onToggleThreat?: () => void;
  aiCoachEnabled: boolean;
  setAiCoachEnabled: (v: boolean) => void;
  coachProps: React.ComponentProps<typeof CoachPanel>;
  drillProps?: DrillPanelProps;
  /** The Live mode panel, rendered inside the Tools tab. */
  liveSlot?: React.ReactNode;
}

const SUMMARY_GRADES: readonly Grade[] = [
  'brilliant',
  'great',
  'inaccuracy',
  'mistake',
  'blunder',
  'missed_win',
];

const SIDEBAR_TABS: readonly { id: SidebarTab; label: string }[] = [
  { id: 'coach', label: 'Coach' },
  { id: 'review', label: 'Review' },
  { id: 'drills', label: 'Drills' },
  { id: 'tools', label: 'Tools' },
];

export function Sidebar({
  activeTab,
  onTabChange,
  soundEnabled = true,
  onToggleSound,
  onOpenShortcuts,
  onOpenSettings,
  dueDrillsCount = 0,
  isLiveSharing = false,
  fenInput,
  setFenInput,
  onImportFenOrPgn,
  parsedPgnGames = [],
  onSelectParsedPgnGames,
  importFeedback = null,
  onReset,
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
  phaseSummary = null,
  estimatedElo = null,
  keyMoments,
  onJumpKeyMoment,
  retryMistakesCount,
  onStartRetryMistakes,
  onSaveMistakesToDeck,
  savedMistakesFeedback = null,
  onExportAnnotatedPgn,
  engineDepth,
  setEngineDepth,
  engineElo,
  setEngineElo,
  eloRange,
  showThreat = false,
  onToggleThreat,
  aiCoachEnabled,
  setAiCoachEnabled,
  coachProps,
  drillProps,
  liveSlot,
}: SidebarProps) {
  const [internalTab, setInternalTab] = useState<SidebarTab>('coach');
  const currentTab = activeTab ?? internalTab;

  const handleSelectTab = (tab: SidebarTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  const summary = summarizeReviews(moveReviews);
  const historyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (currentTab !== 'review') return;
    const el = historyRef.current;
    if (el && activeMoveIndex === moveHistory.length - 1) {
      el.scrollTop = el.scrollHeight;
    }
  }, [currentTab, moveHistory.length, activeMoveIndex]);

  const renderMoveToken = (moveIdx: number, moveNum: number, sideLabel: 'White' | 'Black') => {
    const san = moveHistory[moveIdx];
    const review = moveReviews[moveIdx];
    const gradeClass = review?.grade ?? 'none';
    const symbol = review ? gradeSymbol(review.grade) : '';
    const isBook = review?.grade === 'book';

    return (
      <span
        className={`move-san grade-${gradeClass} ${activeMoveIndex === moveIdx ? 'active-move' : ''}`}
        onClick={() => onSelectMove?.(moveIdx)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectMove?.(moveIdx);
          }
        }}
        title={
          review
            ? `Jump to ${san} (${GRADE_TEXT[review.grade]})`
            : `Jump to ${san}`
        }
        aria-label={`Move ${moveNum} ${sideLabel}: ${san}${review ? `, ${GRADE_TEXT[review.grade]}` : ''}`}
        aria-current={activeMoveIndex === moveIdx ? 'step' : undefined}
      >
        {san}
        {symbol && <span className="move-grade-symbol">{symbol}</span>}
        {isBook && (
          <span className="move-book-badge" aria-label="Book move" title="Opening book move">
            <FaBookOpen />
          </span>
        )}
      </span>
    );
  };

  return (
    <div className="sidebar">
      {/* Header */}
      <div className="header">
        <img src="/favicon.svg" alt="" className="logo" />
        <h1>CarlZen</h1>
        <div className="header-actions">
          {onToggleSound && (
            <button
              type="button"
              className={`header-icon-btn ${soundEnabled ? '' : 'muted'}`}
              onClick={onToggleSound}
              aria-pressed={soundEnabled}
              aria-label={soundEnabled ? 'Mute sound effects' : 'Unmute sound effects'}
              title={soundEnabled ? 'Mute sounds (M)' : 'Unmute sounds (M)'}
            >
              {soundEnabled ? <FaVolumeUp /> : <FaVolumeMute />}
            </button>
          )}
          {onOpenShortcuts && (
            <button
              type="button"
              className="header-icon-btn"
              onClick={onOpenShortcuts}
              aria-label="Open keyboard shortcuts"
              title="Keyboard shortcuts (?)"
            >
              <FaQuestionCircle />
            </button>
          )}
          <button
            type="button"
            className="brand-settings-btn header-icon-btn"
            onClick={onOpenSettings}
            title="Open settings"
            aria-label="Open settings"
          >
            <FaCog />
          </button>
        </div>
      </div>

      {/* Segmented 4-Tab Bar */}
      <div className="sidebar-tabs" role="tablist" aria-label="Sidebar sections">
        {SIDEBAR_TABS.map(({ id, label }) => {
          const isSelected = currentTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`sidebar-tab-${id}`}
              aria-selected={isSelected}
              aria-controls={`sidebar-panel-${id}`}
              className={`sidebar-tab-btn ${isSelected ? 'active' : ''}`}
              onClick={() => handleSelectTab(id)}
            >
              <span>{label}</span>
              {id === 'drills' && dueDrillsCount > 0 && (
                <span className="sidebar-tab-badge" aria-label={`${dueDrillsCount} drills due`}>
                  {dueDrillsCount}
                </span>
              )}
              {id === 'tools' && isLiveSharing && (
                <span
                  className="sidebar-live-dot"
                  aria-label="Screen sharing active"
                  title="Watch Screen active"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Coach */}
      {currentTab === 'coach' && (
        <div
          id="sidebar-panel-coach"
          role="tabpanel"
          aria-labelledby="sidebar-tab-coach"
          className="panel-content coach-section"
        >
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
      )}

      {/* Tab 2: Review */}
      {currentTab === 'review' && (
        <div
          id="sidebar-panel-review"
          role="tabpanel"
          aria-labelledby="sidebar-tab-review"
          className="panel-content review-section"
        >
          {opening && (
            <div className="opening-tag-row" title={`${opening.eco}: ${opening.name}`}>
              <FaBookOpen className="opening-icon" />
              <span className="opening-eco">{opening.eco}</span>
              <span className="opening-name">{opening.name}</span>
            </div>
          )}

          <div className="move-history-header">
            <h3>Move History</h3>
            {onSelectMove && moveHistory.length > 0 && (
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

          {moveHistory.length > 0 ? (
            <>
              <div className="move-history" ref={historyRef}>
                {firstMoveIsBlack ? (
                  <>
                    <div className="move-pair">
                      <span className="move-number">1.</span>
                      <span className="move-san move-placeholder">…</span>
                      {renderMoveToken(0, 1, 'Black')}
                    </div>
                    {Array.from({ length: Math.ceil((moveHistory.length - 1) / 2) }, (_, i) => {
                      const whiteIndex = 1 + i * 2;
                      const blackIndex = 2 + i * 2;
                      const moveNum = i + 2;
                      return (
                        <div key={moveNum} className="move-pair">
                          <span className="move-number">{moveNum}.</span>
                          {renderMoveToken(whiteIndex, moveNum, 'White')}
                          {moveHistory[blackIndex] && renderMoveToken(blackIndex, moveNum, 'Black')}
                        </div>
                      );
                    })}
                  </>
                ) : (
                  Array.from({ length: Math.ceil(moveHistory.length / 2) }, (_, i) => {
                    const whiteIndex = i * 2;
                    const blackIndex = i * 2 + 1;
                    return (
                      <div key={i} className="move-pair">
                        <span className="move-number">{i + 1}.</span>
                        {renderMoveToken(whiteIndex, i + 1, 'White')}
                        {moveHistory[blackIndex] && renderMoveToken(blackIndex, i + 1, 'Black')}
                      </div>
                    );
                  })
                )}
              </div>

              {summary && (
                <p className="review-summary">
                  Accuracy {summary.accuracy}% over {summary.moves} reviewed{' '}
                  {summary.moves === 1 ? 'move' : 'moves'}
                  {SUMMARY_GRADES.filter((g) => summary.counts[g] > 0)
                    .map(
                      (g) =>
                        ` · ${summary.counts[g]} ${GRADE_TEXT[g].toLowerCase()}${summary.counts[g] === 1 ? '' : 's'}`
                    )
                    .join('')}
                </p>
              )}
            </>
          ) : (
            <p className="review-empty-copy">
              Play moves on the board or import a PGN in Tools to review your game.
            </p>
          )}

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
            phaseSummary={phaseSummary}
            estimatedElo={estimatedElo}
            keyMoments={keyMoments}
            onJumpKeyMoment={onJumpKeyMoment}
            retryMistakesCount={retryMistakesCount}
            onStartRetryMistakes={onStartRetryMistakes}
            onSaveMistakesToDeck={onSaveMistakesToDeck}
            savedMistakesFeedback={savedMistakesFeedback}
            onExportAnnotatedPgn={onExportAnnotatedPgn}
          />
        </div>
      )}

      {/* Tab 3: Drills */}
      {currentTab === 'drills' && (
        <div
          id="sidebar-panel-drills"
          role="tabpanel"
          aria-labelledby="sidebar-tab-drills"
          className="panel-content drills-section"
        >
          {drillProps ? (
            <DrillPanel {...drillProps} />
          ) : (
            <p className="review-empty-copy">Analyze a game to build tactical drills.</p>
          )}
        </div>
      )}

      {/* Tab 4: Tools */}
      {currentTab === 'tools' && (
        <div
          id="sidebar-panel-tools"
          role="tabpanel"
          aria-labelledby="sidebar-tab-tools"
          className="tools-tabpanel"
        >
          {/* Multi-line PGN / FEN Importer */}
          <div className="panel-content">
            <div className="tools-section-header">
              <h3>
                <FaChessBoard /> Position & PGN
              </h3>
              <button
                type="button"
                className="btn-secondary reset-btn"
                onClick={onReset}
                title="Reset board"
                aria-label="Reset board"
              >
                <FaTrash /> Reset
              </button>
            </div>
            <div className="input-group">
              <textarea
                id="fen-pgn-input"
                name="fenInput"
                rows={3}
                placeholder="Paste FEN or multi-line PGN (single or multiple games)..."
                aria-label="FEN or PGN input"
                value={fenInput}
                onChange={(e) => setFenInput(e.target.value)}
                className="premium-input pgn-textarea"
              />
              {onImportFenOrPgn && parsedPgnGames.length <= 1 && (
                <div className="pgn-import-actions">
                  <button
                    type="button"
                    className="btn-secondary pgn-load-btn"
                    onClick={onImportFenOrPgn}
                    disabled={fenInput.trim().length === 0}
                  >
                    <FaFileImport /> Load Position / PGN
                  </button>
                </div>
              )}
              {parsedPgnGames.length > 1 && onSelectParsedPgnGames && (
                <div className="pgn-picker-card" role="region" aria-label="Multiple PGN games found">
                  <div className="pgn-picker-header">
                    <span>Found {parsedPgnGames.length} games</span>
                    <button
                      type="button"
                      className="btn-primary pgn-import-all-btn"
                      onClick={() => onSelectParsedPgnGames(parsedPgnGames)}
                    >
                      Import All ({parsedPgnGames.length})
                    </button>
                  </div>
                  <div className="pgn-picker-list">
                    {parsedPgnGames.map((game, idx) => (
                      <button
                        key={`${game.title}-${idx}`}
                        type="button"
                        className="pgn-picker-item"
                        onClick={() => onSelectParsedPgnGames([game])}
                      >
                        <span className="pgn-picker-title">{game.title}</span>
                        <span className="pgn-picker-meta">
                          {game.moves.length} {game.moves.length === 1 ? 'ply' : 'plies'}
                          {game.result ? ` · ${game.result}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {fenError && (
                <p className="error-text" role="alert">
                  {fenError}
                </p>
              )}
              {importFeedback && (
                <p className="import-feedback-text" role="status" aria-live="polite">
                  {importFeedback}
                </p>
              )}
            </div>
          </div>

          {/* Watch Screen (LivePanel) */}
          {liveSlot}

          {/* Engine Settings */}
          <div className="panel-content">
            <details className="engine-settings" open>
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
                  <span>Fast</span>
                  <span>Strong</span>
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
                  <span>Casual</span>
                  <span>Full strength</span>
                </div>
              </div>

              {/* Opponent Threat Toggle */}
              {onToggleThreat && (
                <div className="tools-toggle-row">
                  <label className="tools-toggle-label" htmlFor="tools-threat-toggle">
                    <FaExclamationTriangle /> Show opponent threat
                  </label>
                  <label className="toggle-switch">
                    <input
                      type="checkbox"
                      id="tools-threat-toggle"
                      name="showThreat"
                      aria-label="Show opponent threat arrow"
                      checked={showThreat}
                      onChange={onToggleThreat}
                    />
                    <span className="toggle-slider" />
                  </label>
                </div>
              )}
            </details>
          </div>
        </div>
      )}
    </div>
  );
}
