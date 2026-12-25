import { useEffect } from 'react';
import { FaKeyboard, FaTimes } from 'react-icons/fa';

export interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutEntry {
  keys: string[];
  description: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutEntry[];
}

const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: 'Navigation',
    items: [
      { keys: ['←', 'Ctrl+Z'], description: 'Previous move / Undo' },
      { keys: ['→', 'Ctrl+Y'], description: 'Next move / Redo' },
      { keys: ['Home'], description: 'Jump to game start' },
      { keys: ['End'], description: 'Jump to latest move' },
      { keys: ['[', ']'], description: 'Previous / Next key moment' },
    ],
  },
  {
    title: 'Coaching & Analysis',
    items: [
      { keys: ['T'], description: 'Toggle opponent threat arrow' },
      { keys: ['H'], description: 'Request progressive hint' },
      { keys: ['Space'], description: 'Play top engine move' },
      { keys: ['Esc'], description: 'Exit line preview or close dialog' },
    ],
  },
  {
    title: 'Board & Modes',
    items: [
      { keys: ['F'], description: 'Flip board orientation' },
      { keys: ['M'], description: 'Mute or unmute sound effects' },
      { keys: ['?'], description: 'Open keyboard shortcuts' },
    ],
  },
];

export function ShortcutsModal({ isOpen, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div className="sheet-backdrop shortcuts-backdrop" onClick={onClose} role="presentation">
      <div
        className="shortcuts-modal glass-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="shortcuts-modal-header">
          <h2 id="shortcuts-modal-title">
            <FaKeyboard /> Keyboard Shortcuts
          </h2>
          <button
            type="button"
            className="btn-secondary shortcuts-close-btn"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            autoFocus
          >
            <FaTimes /> Close
          </button>
        </div>

        <div className="shortcuts-groups-grid">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="shortcuts-group">
              <h3>{group.title}</h3>
              <ul className="shortcuts-list">
                {group.items.map((item) => (
                  <li key={item.description} className="shortcut-row">
                    <span className="shortcut-description">{item.description}</span>
                    <span className="shortcut-keys">
                      {item.keys.map((key) => (
                        <kbd key={key} className="shortcut-key">
                          {key}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
