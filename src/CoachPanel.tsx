import { FaRobot } from 'react-icons/fa';

export interface EngineLineDisplay {
  rank: number;
  evalStr: string;
  sanMoves: string[];
  uciMove: string;
}

interface CoachPanelProps {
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
}

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  checkmate: { label: '♚ Checkmate', className: 'status-checkmate' },
  stalemate: { label: '⚖ Stalemate — Draw', className: 'status-draw' },
  draw:      { label: '⚖ Draw', className: 'status-draw' },
  check:     { label: '⚠ Check!', className: 'status-check' },
};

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
}: CoachPanelProps) {
  const statusInfo = STATUS_LABELS[gameStatus];

  return (
    <div className="coach-feedback">
      {/* Game over / check banner */}
      {statusInfo && (
        <div className={`game-status-banner ${statusInfo.className}`}>
          {statusInfo.label}
        </div>
      )}

      {!isEngineReady ? (
        <div className="engine-loading">
          <div className="loading-spinner" />
          <p>Loading Stockfish 19…</p>
        </div>
      ) : gameStatus === 'checkmate' || gameStatus === 'stalemate' || gameStatus === 'draw' ? (
        <p className="pulse-text" style={{ marginTop: '12px' }}>Game over — reset or load a new position.</p>
      ) : bestMoveSAN ? (
        <>
          <div className={`analysis-status-slot ${analysisStatus ? 'visible' : 'empty'}`}>
            <p className="analysis-status-text">{analysisStatus || ' '}</p>
          </div>
          <div className="analysis-progress-block">
            <div className="analysis-progress-track" role="progressbar" aria-label="Analysis progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(analysisProgress)}>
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
            className="btn-secondary play-best-btn"
            onClick={makeBestMove}
          >
            <FaRobot /> Play Best Move
          </button>

          {engineLines && engineLines.length > 0 && (
            <div className="engine-variations-box">
              <div className="engine-variations-header">Top Engine Lines</div>
              <div className="engine-variations-list">
                {engineLines.map((line) => (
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
                ))}
              </div>
            </div>
          )}

          {isAiSummaryEnabled && (isCoaching || coachAdvice) && (
            <div className="ai-advice-container" aria-live="polite" aria-busy={isCoaching}>
              {isCoaching && !coachAdvice ? (
                <p className="ai-advice-text pulse-text" style={{ opacity: 0.8, fontStyle: 'italic' }}>
                  CarlZen is formulating advice...
                </p>
              ) : (
                <p className="ai-advice-text">
                  {coachAdvice}
                  {isCoaching && <span className="cursor-blink">|</span>}
                </p>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <div className={`analysis-status-slot ${analysisStatus ? 'visible' : 'empty'}`}>
            <p className="analysis-status-text">{analysisStatus || ' '}</p>
          </div>
          <div className="analysis-progress-block">
            <div className="analysis-progress-track" role="progressbar" aria-label="Analysis progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={isAnalyzing ? Math.round(analysisProgress) : undefined}>
              <div className="analysis-progress-fill" style={{ width: `${analysisProgress}%` }} />
            </div>
            <div className="analysis-progress-label">{analysisProgressLabel || (isAnalyzing ? 'Analyzing…' : 'Waiting for analysis…')}</div>
          </div>
        </>
      )}
    </div>
  );
}
