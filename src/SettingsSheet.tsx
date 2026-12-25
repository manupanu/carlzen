import { useEffect } from 'react';
import {
  FaCloud,
  FaCog,
  FaDownload,
  FaGraduationCap,
  FaPalette,
  FaUpload,
  FaVolumeUp,
} from 'react-icons/fa';
import type { CoachLevel, CoachStyle } from './ai';
import type { BoardTheme } from './sync';

export interface SettingsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  syncToken: string;
  setSyncToken: (value: string) => void;
  onSyncNow: () => void;
  syncStatus: string;
  isSyncing: boolean;
  isOnline: boolean;
  onExportSessions: () => void;
  onImportSessions: (file: File) => void;
  canInstall: boolean;
  onInstallApp: () => void;
  boardTheme?: BoardTheme;
  onBoardThemeChange?: (theme: BoardTheme) => void;
  soundEnabled?: boolean;
  onSoundEnabledChange?: (enabled: boolean) => void;
  coachLevel?: CoachLevel;
  onCoachLevelChange?: (level: CoachLevel) => void;
  coachStyle?: CoachStyle;
  onCoachStyleChange?: (style: CoachStyle) => void;
}

export const MIN_TOKEN_LENGTH = 16;

const BOARD_THEME_OPTIONS: readonly {
  id: BoardTheme;
  label: string;
  light: string;
  dark: string;
}[] = [
  { id: 'sage', label: 'Classic Sage', light: '#ebecd0', dark: '#779556' },
  { id: 'walnut', label: 'Walnut', light: '#f0d9b5', dark: '#b58863' },
  { id: 'slate', label: 'Slate', light: '#dee3e6', dark: '#8ca2ad' },
  { id: 'ocean', label: 'Ocean', light: '#d8e6ef', dark: '#5280a0' },
];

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

export function SettingsSheet({
  isOpen,
  onClose,
  syncToken,
  setSyncToken,
  onSyncNow,
  syncStatus,
  isSyncing,
  isOnline,
  onExportSessions,
  onImportSessions,
  canInstall,
  onInstallApp,
  boardTheme = 'sage',
  onBoardThemeChange,
  soundEnabled = true,
  onSoundEnabledChange,
  coachLevel = 'club',
  onCoachLevelChange,
  coachStyle = 'direct',
  onCoachStyleChange,
}: SettingsSheetProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const tokenLength = syncToken.trim().length;
  const tokenTooShort = tokenLength > 0 && tokenLength < MIN_TOKEN_LENGTH;
  const showAppearanceCard = Boolean(onBoardThemeChange || onSoundEnabledChange);
  const showCoachCard = Boolean(onCoachLevelChange || onCoachStyleChange);

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <aside
        className="settings-sheet glass-panel"
        onClick={(event) => event.stopPropagation()}
        aria-modal="true"
        aria-label="Application settings"
        role="dialog"
      >
        <div className="settings-sheet-header">
          <div>
            <p className="settings-sheet-kicker">Workspace</p>
            <h2>
              <FaCog /> CarlZen Setup
            </h2>
            <p className="settings-sheet-copy">
              Configure sync, board appearance, coaching defaults, and local backups.
            </p>
          </div>
          <button type="button" className="btn-secondary settings-close-btn" onClick={onClose} autoFocus>
            Close
          </button>
        </div>

        <div className="settings-grid">
          {showAppearanceCard && (
            <section className="settings-card">
              <h3>
                <FaPalette /> Board & Sound
              </h3>
              {onBoardThemeChange && (
                <div className="settings-field">
                  <span className="settings-field-label">Board Theme</span>
                  <div className="board-theme-grid" role="group" aria-label="Board theme">
                    {BOARD_THEME_OPTIONS.map((theme) => (
                      <button
                        key={theme.id}
                        type="button"
                        className={`board-theme-btn ${boardTheme === theme.id ? 'active' : ''}`}
                        aria-pressed={boardTheme === theme.id}
                        onClick={() => onBoardThemeChange(theme.id)}
                      >
                        <span className="theme-swatch" aria-hidden="true">
                          <span className="theme-swatch-half" style={{ backgroundColor: theme.light }} />
                          <span className="theme-swatch-half" style={{ backgroundColor: theme.dark }} />
                        </span>
                        <span>{theme.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {onSoundEnabledChange && (
                <div className="settings-toggle-row">
                  <span className="settings-toggle-label">
                    <FaVolumeUp /> Sound Effects
                  </span>
                  <label className="toggle-switch">
                    <input
                      type="checkbox"
                      id="settings-sound-toggle"
                      name="soundEnabled"
                      aria-label="Enable board sound effects"
                      checked={soundEnabled}
                      onChange={(event) => onSoundEnabledChange(event.target.checked)}
                    />
                    <span className="toggle-slider" />
                  </label>
                </div>
              )}
            </section>
          )}

          {showCoachCard && (
            <section className="settings-card">
              <h3>
                <FaGraduationCap /> Coach Defaults
              </h3>
              <p className="settings-card-copy">
                Choose the default explanation depth and coaching voice for AI feedback.
              </p>
              {onCoachLevelChange && (
                <div className="settings-field">
                  <span className="settings-field-label">Skill Level</span>
                  <div className="settings-pill-group" role="group" aria-label="Default coach skill level">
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
                </div>
              )}
              {onCoachStyleChange && (
                <div className="settings-field">
                  <span className="settings-field-label">Coaching Style</span>
                  <div className="settings-pill-group" role="group" aria-label="Default coach style">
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
                </div>
              )}
            </section>
          )}

          <section className="settings-card">
            <h3>
              <FaCloud /> Cross-device sync
            </h3>
            <p className="settings-card-copy">
              Use the same memorable token on each device. CarlZen keeps the newest saved state.
            </p>
            <div className={`sync-pill ${isOnline ? 'online' : 'offline'}`}>
              {isOnline ? 'Online' : 'Offline'}
            </div>
            <input
              type="text"
              id="settings-sync-token"
              name="syncToken"
              aria-label="Cross-device sync token"
              placeholder="Sync token (min. 16 characters)..."
              value={syncToken}
              onChange={(event) => setSyncToken(event.target.value)}
              className="premium-input"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
            <button
              type="button"
              className="btn-secondary"
              onClick={onSyncNow}
              disabled={isSyncing || tokenLength < MIN_TOKEN_LENGTH}
            >
              {isSyncing ? 'Syncing...' : 'Sync now'}
            </button>
            {tokenTooShort && (
              <p className="sync-status-text">
                {MIN_TOKEN_LENGTH - tokenLength} more {MIN_TOKEN_LENGTH - tokenLength === 1 ? 'character' : 'characters'} needed.
              </p>
            )}
            <p className="sync-status-text" role="status" aria-live="polite">
              {syncStatus}
            </p>
          </section>

          <section className="settings-card">
            <h3>
              <FaDownload /> Backups
            </h3>
            <p className="settings-card-copy">
              Export your games to JSON before big edits, or import a backup to restore them later.
            </p>
            <div className="session-tools-row">
              <button type="button" className="btn-secondary" onClick={onExportSessions}>
                Export games
              </button>
              <label className="btn-secondary import-btn" htmlFor="settings-import-file">
                <FaUpload /> Import games
                <input
                  type="file"
                  id="settings-import-file"
                  name="importFile"
                  aria-label="Import games from JSON backup"
                  accept="application/json,.json"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) {
                      onImportSessions(file);
                    }
                    event.target.value = '';
                  }}
                />
              </label>
            </div>
          </section>

          <section className="settings-card settings-card-wide">
            <h3>Install the app</h3>
            <p className="settings-card-copy">
              Install CarlZen to launch it like a native chess notebook with its own icon and standalone window.
            </p>
            {canInstall ? (
              <button type="button" className="btn-primary settings-install-btn" onClick={onInstallApp}>
                Install CarlZen
              </button>
            ) : (
              <div className="settings-install-note">
                <p className="settings-card-copy">
                  If your browser does not show an install prompt automatically, open the browser menu and choose
                  <strong> Install app</strong> or <strong>Add to Home Screen</strong>.
                </p>
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
