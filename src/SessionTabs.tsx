import { useState } from 'react';
import { FaPlus, FaTimes } from 'react-icons/fa';

import type { MoveReview } from './live/review';

export interface HistEntry {
  fen: string;
  san: string;
  review?: MoveReview;
}

export interface Session {
  id: string;
  name: string;
  fen: string;
  orientation: 'white' | 'black';
  undoStack: HistEntry[];
  redoStack: HistEntry[];
  lastMove?: { from: string; to: string } | null;
  updatedAt: number;
}

interface SessionTabsProps {
  sessions: Session[];
  activeId: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onClose: (id: string, e: React.MouseEvent) => void;
  onRename: (id: string, newName: string) => void;
}

export function SessionTabs({ sessions, activeId, onSelect, onAdd, onClose, onRename }: SessionTabsProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string>('');

  const startRename = (session: Session) => {
    setEditingId(session.id);
    setEditingName(session.name);
  };

  const submitRename = (session: Session) => {
    const trimmed = editingName.trim();
    if (trimmed && trimmed !== session.name) {
      onRename(session.id, trimmed);
    }
    setEditingId(null);
  };

  return (
    <div className="tabs-container" role="tablist" aria-label="Games">
      {sessions.map((session) => (
        <div
          key={session.id}
          className={`tab ${session.id === activeId ? 'active' : ''}`}
          role="tab"
          tabIndex={session.id === activeId ? 0 : -1}
          aria-selected={session.id === activeId}
          onClick={() => onSelect(session.id)}
          onKeyDown={(e) => {
            if (editingId === session.id) return;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              e.stopPropagation();
              const currentIndex = sessions.findIndex((item) => item.id === session.id);
              const nextIndex = (currentIndex + (e.key === 'ArrowRight' ? 1 : -1) + sessions.length) % sessions.length;
              onSelect(sessions[nextIndex].id);
              e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[nextIndex]?.focus();
              return;
            }
            if (e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect(session.id);
            } else if (e.key === 'F2') {
              e.preventDefault();
              startRename(session);
            }
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            startRename(session);
          }}
          title="Double-click or press F2 to rename"
        >
          {editingId === session.id ? (
            <input
              type="text"
              id={`tab-rename-input-${session.id}`}
              name="tabRename"
              aria-label="Rename game session tab"
              className="tab-rename-input"
              value={editingName}
              autoFocus
              onChange={(e) => setEditingName(e.target.value)}
              onBlur={() => submitRename(session)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitRename(session);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingId(null);
                }
              }}
            />
          ) : (
            <span className="tab-name">{session.name}</span>
          )}
          {sessions.length > 1 && (
            <button
              className="tab-close"
              onClick={(e) => onClose(session.id, e)}
              onDoubleClick={(e) => e.stopPropagation()}
              title="Close game"
              aria-label={`Close ${session.name}`}
            >
              <FaTimes />
            </button>
          )}
        </div>
      ))}
      <button className="tab-add" onClick={onAdd} title="New Game" aria-label="New game">
        <FaPlus />
      </button>
    </div>
  );
}
