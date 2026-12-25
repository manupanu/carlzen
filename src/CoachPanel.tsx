import { useState, type FormEvent } from 'react';
import { FaBookOpen, FaLightbulb, FaPaperPlane, FaPlay, FaRobot } from 'react-icons/fa';
import type { CoachLevel, CoachMode, CoachStyle } from './ai';
import type { PositionInsights } from './chessInsights';
import { GRADE_TEXT, gradeSymbol, type MoveReview } from './live/review';

export interface EngineLineDisplay {
  rank: number;
  evalStr: string;
  sanMoves: string[];
  uciMove: string;
  pvUci?: string[];
}

export interface CoachThreadMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: CoachMode;
}

export interface BookContinuationItem {
  san: string;
  eco: string;
  name: string;
}

export interface CoachPanelProps {
  evaluation: string;
  bestMoveSAN: string;
  coachAdvice: string;
  isCoaching: boolean;
  isAnalyzing: boolean;
  analysisStatus: string;
  analysisProgress: number;
  analysisProgressLabel: string;
  isEngineReady: boolean;
  gameStatus: string; // '', 'check', 'checkmate', 'stalemate', 'draw'
  makeBestMove: () => void;
  isAiSummaryEnabled: boolean;
  engineLines?: EngineLineDisplay[];
  onPlayMoveUCI?: (uci: string) => void;
  coachLevel?: CoachLevel;
  onCoachLevelChange?: (level: CoachLevel) => void;
  coachStyle?: CoachStyle;
  onCoachStyleChange?: (style: CoachStyle) => void;
  insights?: PositionInsights | null;
  threatSan?: string | null;
  onHighlightSquares?: (squares: string[]) => void;
  coachMessages?: CoachThreadMessage[];
  onAskFollowUp?: (question: string) => void;
  onPreviewVariation?: (pvUci: string[], plyIndex: number) => void;
  activePreview?: { lineIndex: number; plyIndex: number } | null;
  bookContinuations?: BookContinuationItem[];
  onPlayBookMove?: (san: string) => void;
  playedReview?: { san: string; review: MoveReview } | null;
  hideEngineLines?: boolean;
  onRequestHint?: (tier: 1 | 2 | 3) => void;
  hintTier?: 0 | 1 | 2 | 3;
}

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  checkmate: { label: '♚ Checkmate', className: 'status-checkmate' },
  stalemate: { label: '⚖ Stalemate — Draw', className: 'status-draw' },
  draw: { label: '⚖ Draw', className: 'status-draw' },
  check: { label: '⚠ Check!', className: 'status-check' },
};

const COACH_LEVEL_OPTIONS: readonly { value: CoachLevel; label: string }[] = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'club', label: 'Club' },
  { value: 'advanced', label: 'Advanced' },
];

const COACH_STYLE_OPTIONS: readonly { value: CoachStyle; label: string }[] = [
  { value: 'direct', label: 'Direct' },
  { value: 'socratic', label: 'Socratic' },
  { value: 'encouraging', label: 'Encouraging' },
];

const QUICK_PROMPTS: readonly string[] = [
  'Why not my move?',
  "Opponent's threat?",
  'Best plan?',
  'Simpler move?',
];

const HINT_TIERS: readonly { tier: 1 | 2 | 3; label: string }[] = [
  { tier: 1, label: 'Idea' },
  { tier: 2, label: 'Piece & Square' },
  { tier: 3, label: 'Show Move' },
];

function formatReviewVerdict(san: string, review: MoveReview): string {
  const label = GRADE_TEXT[review.grade];
  const isError =
    review.grade === 'inaccuracy' ||
    review.grade === 'mistake' ||
    review.grade === 'blunder' ||
    review.grade === 'missed_win';

  if (isError) {
    const bestSuffix = review.bestSan ? ` · Best was ${review.bestSan}` : '';
    return `${label} (−${review.lostPct}%)${bestSuffix}`;
  }

  const symbol = gradeSymbol(review.grade);
  return `${label}${symbol ? ` ${symbol}` : ''} · ${san}`;
}

export function CoachPanel({
  evaluation,
  bestMoveSAN,
  coachAdvice,
  isCoaching,
  isAnalyzing,
  analysisStatus,
  analysisProgress,
  analysisProgressLabel,
  isEngineReady,
  gameStatus,
  makeBestMove,
  isAiSummaryEnabled,
  engineLines,
  onPlayMoveUCI,
  coachLevel = 'club',
  onCoachLevelChange,
  coachStyle = 'direct',
  onCoachStyleChange,
  insights,
  threatSan,
  onHighlightSquares,
  coachMessages,
  onAskFollowUp,
  onPreviewVariation,
  activePreview,
  bookContinuations,
  onPlayBookMove,
  playedReview,
  hideEngineLines = false,
  onRequestHint,
  hintTier = 0,
}: CoachPanelProps) {
  const [followUpInput, setFollowUpInput] = useState('');
  const statusInfo = STATUS_LABELS[gameStatus];
  const isGameOver = gameStatus === 'checkmate' || gameStatus === 'stalemate' || gameStatus === 'draw';

  const hasPersonaControls = Boolean(onCoachLevelChange || onCoachStyleChange);
  const motifs = insights?.motifs ?? [];
  const hasConceptChips = !hideEngineLines && (motifs.length > 0 || Boolean(threatSan));
  const hasBookContinuations = !hideEngineLines && Boolean(bookContinuations && bookContinuations.length > 0);

  const hasThreadMessages = Boolean(coachMessages && coachMessages.length > 0);
  const showAiContainer =
    hasThreadMessages ||
    isCoaching ||
    Boolean(coachAdvice) ||
    (isAiSummaryEnabled && Boolean(onAskFollowUp));

  const handleFollowUpSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = followUpInput.trim();
    if (!trimmed || isCoaching || !onAskFollowUp) return;
    onAskFollowUp(trimmed);
    setFollowUpInput('');
  };

  const renderCoachThread = () => {
    if (!showAiContainer) return null;

    const lastMessage = coachMessages && coachMessages.length > 0 ? coachMessages[coachMessages.length - 1] : null;
    const showStreamingBubble = isCoaching && (!lastMessage || lastMessage.role !== 'assistant');

    return (
      <div className="ai-advice-container" aria-live="polite" aria-busy={isCoaching}>
        {hasThreadMessages && coachMessages ? (
          <div className="coach-thread" role="log" aria-label="Coach conversation">
            {coachMessages.map((msg, idx) => {
              const isStreamingThis =
                isCoaching && msg.role === 'assistant' && idx === coachMessages.length - 1;
              return (
                <div key={msg.id} className={`coach-message coach-message-${msg.role}`}>
                  <p className="ai-advice-text">
                    {msg.content}
                    {isStreamingThis && <span className="cursor-blink">|</span>}
                  </p>
                </div>
              );
            })}
            {showStreamingBubble && (
              <div className="coach-message coach-message-assistant">
                {coachAdvice ? (
                  <p className="ai-advice-text">
                    {coachAdvice}
                    <span className="cursor-blink">|</span>
                  </p>
                ) : (
                  <p className="ai-advice-text pulse-text" style={{ opacity: 0.8, fontStyle: 'italic' }}>
                    CarlZen is formulating advice...
                  </p>
                )}
              </div>
            )}
          </div>
        ) : isCoaching && !coachAdvice ? (
          <p className="ai-advice-text pulse-text" style={{ opacity: 0.8, fontStyle: 'italic' }}>
            CarlZen is formulating advice...
          </p>
        ) : coachAdvice ? (
          <p className="ai-advice-text">
            {coachAdvice}
            {isCoaching && <span className="cursor-blink">|</span>}
          </p>
        ) : null}

        {onAskFollowUp && (
          <div className="coach-followup-section">
            <div className="coach-quick-prompts" role="group" aria-label="Quick coach questions">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="coach-quick-prompt-btn"
                  disabled={isCoaching}
                  onClick={() => onAskFollowUp(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
            <form className="coach-followup-form" onSubmit={handleFollowUpSubmit}>
              <input
                type="text"
                className="premium-input coach-followup-input"
                placeholder="Ask CarlZen..."
                aria-label="Ask CarlZen a follow-up question"
                value={followUpInput}
                onChange={(event) => setFollowUpInput(event.target.value)}
                disabled={isCoaching}
              />
              <button
                type="submit"
                className="btn-secondary coach-followup-send"
                disabled={isCoaching || followUpInput.trim().length === 0}
                aria-label="Send question"
                title="Send question"
              >
                <FaPaperPlane />
                <span>Send</span>
              </button>
            </form>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="coach-feedback">
      {/* Compact Persona Bar */}
      {hasPersonaControls && (
        <div className="coach-persona-bar">
          {onCoachLevelChange && (
            <div className="persona-group" role="group" aria-label="Coach skill level">
              {COACH_LEVEL_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`persona-pill ${coachLevel === opt.value ? 'active' : ''}`}
                  aria-pressed={coachLevel === opt.value}
                  onClick={() => onCoachLevelChange(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          {onCoachStyleChange && (
            <div className="persona-group" role="group" aria-label="Coach style">
              {COACH_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`persona-pill ${coachStyle === opt.value ? 'active' : ''}`}
                  aria-pressed={coachStyle === opt.value}
                  onClick={() => onCoachStyleChange(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Game over / check banner */}
      {statusInfo && (
        <div className={`game-status-banner ${statusInfo.className}`}>
          {statusInfo.label}
        </div>
      )}

      {/* Move review verdict banner */}
      {playedReview && !hideEngineLines && (
        <div className={`coach-review-banner grade-${playedReview.review.grade}`} role="status">
          <span className="coach-review-text">
            {formatReviewVerdict(playedReview.san, playedReview.review)}
          </span>
        </div>
      )}

      {!isEngineReady ? (
        <div className="engine-loading">
          <div className="loading-spinner" />
          <p>Loading Stockfish 19…</p>
        </div>
      ) : isGameOver ? (
        <>
          <p className="pulse-text" style={{ marginTop: '12px' }}>
            Game over — reset or load a new position.
          </p>
          {renderCoachThread()}
        </>
      ) : hideEngineLines ? (
        <div className="coach-spoiler-free">
          {onRequestHint ? (
            <div className="coach-hint-strip" role="group" aria-label="Progressive hints">
              <div className="coach-hint-header">
                <FaLightbulb /> Need a hint?
              </div>
              <div className="coach-hint-buttons">
                {HINT_TIERS.map(({ tier, label }) => (
                  <button
                    key={tier}
                    type="button"
                    className={`btn-secondary coach-hint-btn ${hintTier >= tier ? 'active' : ''}`}
                    aria-pressed={hintTier >= tier}
                    onClick={() => onRequestHint(tier)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="coach-spoiler-note">Engine lines hidden to keep this mode spoiler-free.</p>
          )}
          {renderCoachThread()}
        </div>
      ) : bestMoveSAN ? (
        <>
          <div className={`analysis-status-slot ${analysisStatus ? 'visible' : 'empty'}`}>
            <p className="analysis-status-text">{analysisStatus || ' '}</p>
          </div>
          <div className="analysis-progress-block">
            <div
              className="analysis-progress-track"
              role="progressbar"
              aria-label="Analysis progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(analysisProgress)}
            >
              <div className="analysis-progress-fill" style={{ width: `${analysisProgress}%` }} />
            </div>
            <div className="analysis-progress-label">{analysisProgressLabel || ' '}</div>
          </div>
          {/* Eval badge */}
          <div className="eval-text-row">
            <span className="eval-label">Evaluation: {evaluation}</span>
          </div>

          <p className="best-move-line">
            Best move:{' '}
            <strong className="best-move-san">{bestMoveSAN}</strong>
          </p>
          <button
            type="button"
            className="btn-secondary play-best-btn"
            onClick={makeBestMove}
          >
            <FaRobot /> Play Best Move
          </button>

          {/* Concept Chips */}
          {hasConceptChips && (
            <div className="concept-chips-row" role="group" aria-label="Position concepts">
              {threatSan && (
                <span className="concept-chip concept-chip-threat" title={`Opponent threatens ${threatSan}`}>
                  Threat: {threatSan}
                </span>
              )}
              {motifs.map((motif) => (
                <button
                  key={`${motif.id}-${motif.label}`}
                  type="button"
                  className={`concept-chip concept-chip-${motif.category}`}
                  title={motif.description}
                  onMouseEnter={() => onHighlightSquares?.(motif.squares)}
                  onMouseLeave={() => onHighlightSquares?.([])}
                  onFocus={() => onHighlightSquares?.(motif.squares)}
                  onBlur={() => onHighlightSquares?.([])}
                  onClick={() => onHighlightSquares?.(motif.squares)}
                >
                  {motif.label}
                </button>
              ))}
            </div>
          )}

          {/* Book Continuations */}
          {hasBookContinuations && bookContinuations && (
            <div className="book-continuations-box">
              <div className="book-continuations-header">
                <FaBookOpen /> Book Continuations
              </div>
              <div className="book-continuations-list" role="group" aria-label="Opening book continuations">
                {bookContinuations.map((item) => (
                  <button
                    key={`${item.eco}-${item.san}`}
                    type="button"
                    className="book-continuation-chip"
                    title={`${item.eco}: ${item.name}`}
                    onClick={() => onPlayBookMove?.(item.san)}
                  >
                    <span className="book-move-san">{item.san}</span>
                    <span className="book-move-name">{item.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Multi-PV Lines */}
          {engineLines && engineLines.length > 0 && (
            <div className="engine-variations-box">
              <div className="engine-variations-header">Top Engine Lines</div>
              <div className="engine-variations-list">
                {engineLines.map((line, lineIndex) => {
                  if (onPreviewVariation) {
                    const pvUci =
                      line.pvUci && line.pvUci.length > 0
                        ? line.pvUci
                        : line.uciMove
                        ? [line.uciMove]
                        : [];
                    const canPlayFirst = Boolean(line.uciMove && line.uciMove.length >= 4);
                    return (
                      <div key={line.rank} className="engine-variation-row engine-variation-explorable">
                        <span className={`engine-variation-rank rank-${line.rank}`}>{line.rank}</span>
                        <span className="engine-variation-eval">{line.evalStr}</span>
                        <div className="engine-variation-tokens">
                          {line.sanMoves.map((san, plyIndex) => {
                            const isTokenActive =
                              activePreview?.lineIndex === lineIndex &&
                              activePreview?.plyIndex === plyIndex;
                            const canPreview = pvUci.length > 0 && plyIndex < pvUci.length;
                            return (
                              <button
                                key={`${line.rank}-${plyIndex}`}
                                type="button"
                                className={`pv-move-token ${isTokenActive ? 'active' : ''}`}
                                disabled={!canPreview}
                                aria-pressed={isTokenActive}
                                onClick={() => onPreviewVariation(pvUci, plyIndex)}
                                title={`Preview ${san}`}
                              >
                                {san}
                              </button>
                            );
                          })}
                        </div>
                        {onPlayMoveUCI && (
                          <button
                            type="button"
                            className="engine-variation-play-btn"
                            disabled={!canPlayFirst}
                            onClick={() => onPlayMoveUCI(line.uciMove)}
                            title={`Play ${line.sanMoves[0] || line.uciMove}`}
                            aria-label={`Play ${line.sanMoves[0] || line.uciMove}`}
                          >
                            <FaPlay />
                          </button>
                        )}
                      </div>
                    );
                  }

                  return (
                    <button
                      key={line.rank}
                      type="button"
                      className="engine-variation-row"
                      disabled={!line.uciMove || line.uciMove.length < 4}
                      onClick={() => onPlayMoveUCI?.(line.uciMove)}
                      title={`Play ${line.sanMoves[0] || line.uciMove}`}
                    >
                      <span className={`engine-variation-rank rank-${line.rank}`}>{line.rank}</span>
                      <span className="engine-variation-eval">{line.evalStr}</span>
                      <span className="engine-variation-san">{line.sanMoves.join(' ')}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {renderCoachThread()}
        </>
      ) : (
        <>
          <div className={`analysis-status-slot ${analysisStatus ? 'visible' : 'empty'}`}>
            <p className="analysis-status-text">{analysisStatus || ' '}</p>
          </div>
          <div className="analysis-progress-block">
            <div
              className="analysis-progress-track"
              role="progressbar"
              aria-label="Analysis progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={isAnalyzing ? Math.round(analysisProgress) : undefined}
            >
              <div className="analysis-progress-fill" style={{ width: `${analysisProgress}%` }} />
            </div>
            <div className="analysis-progress-label">
              {analysisProgressLabel || (isAnalyzing ? 'Analyzing…' : 'Waiting for analysis…')}
            </div>
          </div>
          {renderCoachThread()}
        </>
      )}
    </div>
  );
}
