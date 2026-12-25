import {
  FaExclamationTriangle,
  FaLightbulb,
  FaRedo,
  FaRobot,
  FaSyncAlt,
  FaUndo,
} from 'react-icons/fa';

export type PlayMode = 'analysis' | 'play-white' | 'play-black';

export interface BoardControlsProps {
  bestMoveSAN: string;
  evaluation: string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onFlip: () => void;
  playMode: PlayMode;
  onSetPlayMode: (mode: PlayMode) => void;
  showThreat?: boolean;
  onToggleThreat?: () => void;
  threatSan?: string | null;
  showHintButton?: boolean;
  onRequestHint?: () => void;
  hintLabel?: string;
}

export function BoardControls({
  bestMoveSAN,
  evaluation,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onFlip,
  playMode,
  onSetPlayMode,
  showThreat = false,
  onToggleThreat,
  threatSan,
  showHintButton = false,
  onRequestHint,
  hintLabel = 'Hint',
}: BoardControlsProps) {
  return (
    <div className="board-controls">
      {bestMoveSAN && playMode === 'analysis' && !showHintButton && (
        <div className="mobile-best-move-hint">
          <FaRobot /> {bestMoveSAN} ({evaluation})
        </div>
      )}

      <div className="play-mode-selector" role="group" aria-label="Game mode">
        <button
          type="button"
          className={`mode-btn ${playMode === 'analysis' ? 'mode-active' : ''}`}
          aria-pressed={playMode === 'analysis'}
          onClick={() => onSetPlayMode('analysis')}
          title="Analysis mode (manual moves for both sides)"
        >
          Analyze
        </button>
        <button
          type="button"
          className={`mode-btn ${playMode === 'play-white' ? 'mode-active' : ''}`}
          aria-pressed={playMode === 'play-white'}
          onClick={() => onSetPlayMode('play-white')}
          title="Play as White against CarlZen computer"
        >
          Play White
        </button>
        <button
          type="button"
          className={`mode-btn ${playMode === 'play-black' ? 'mode-active' : ''}`}
          aria-pressed={playMode === 'play-black'}
          onClick={() => onSetPlayMode('play-black')}
          title="Play as Black against CarlZen computer"
        >
          Play Black
        </button>
      </div>

      <div className="board-action-buttons">
        {showHintButton && onRequestHint && (
          <button
            type="button"
            className="btn-secondary board-hint-btn"
            onClick={onRequestHint}
            title="Get a progressive hint (H)"
            aria-label={hintLabel}
          >
            <FaLightbulb /> <span>{hintLabel}</span>
          </button>
        )}
        {onToggleThreat && (
          <button
            type="button"
            className={`btn-secondary icon-btn threat-toggle-btn ${showThreat ? 'active' : ''}`}
            onClick={onToggleThreat}
            aria-pressed={showThreat}
            aria-label={
              showThreat && threatSan
                ? `Hide opponent threat (${threatSan})`
                : 'Toggle opponent threat'
            }
            title={
              showThreat && threatSan
                ? `Opponent threat: ${threatSan} (T)`
                : 'Show opponent threat (T)'
            }
          >
            <FaExclamationTriangle />
            {showThreat && threatSan && <span className="threat-btn-san">{threatSan}</span>}
          </button>
        )}
        <button
          type="button"
          className="btn-secondary icon-btn"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z or ←)"
          aria-label="Undo"
        >
          <FaUndo />
        </button>
        <button
          type="button"
          className="btn-secondary icon-btn"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo (Ctrl+Y or →)"
          aria-label="Redo"
        >
          <FaRedo />
        </button>
        <button
          type="button"
          className="btn-secondary icon-btn"
          onClick={onFlip}
          title="Flip board (F)"
          aria-label="Flip board"
        >
          <FaSyncAlt />
        </button>
      </div>
    </div>
  );
}
