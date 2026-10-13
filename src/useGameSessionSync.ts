import { useState, useEffect, useRef, useCallback, startTransition } from 'react';
import type { Session } from './SessionTabs';
import {
  START_FEN,
  createSession,
  isTrivialState,
  normalizeSessions,
} from './sessions';
import { pushSyncState, pullSyncState, type SyncState } from './sync';
import { MIN_TOKEN_LENGTH } from './SettingsSheet';

const SESSIONS_KEY = 'carlzen_sessions';
const ACTIVE_SESSION_KEY = 'carlzen_active_session';
const SYNC_TOKEN_KEY = 'carlzen_sync_token';
const SYNC_UPDATED_AT_KEY = 'carlzen_sync_updated_at';

export interface SessionBackupFile {
  version: 1;
  exportedAt: string;
  state: {
    sessions: Session[];
    activeSessionId: string;
  };
}

export function useGameSessionSync(isOnline: boolean) {
  const [sessions, setSessions] = useState<Session[]>(() => {
    const saved = localStorage.getItem(SESSIONS_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return normalizeSessions(parsed);
      } catch {
        localStorage.removeItem(SESSIONS_KEY);
      }
    }

    const oldSavedFen = localStorage.getItem('carlzen_board_state');
    return [createSession('Game 1', { fen: oldSavedFen || START_FEN })];
  });

  const [activeSessionId, setActiveSessionId] = useState<string>(
    () => localStorage.getItem(ACTIVE_SESSION_KEY) || ''
  );
  const [syncToken, setSyncToken] = useState(() => localStorage.getItem(SYNC_TOKEN_KEY) || '');
  const [documentUpdatedAt, setDocumentUpdatedAt] = useState<number>(() => {
    const saved = Number(localStorage.getItem(SYNC_UPDATED_AT_KEY));
    return Number.isFinite(saved) && saved >= 0 ? saved : 0;
  });

  const [syncStatus, setSyncStatus] = useState('Sync disabled. Add a token to enable sync.');
  const [isSyncing, setIsSyncing] = useState(false);

  const applyingRemoteStateRef = useRef(false);
  const repairingActiveSessionRef = useRef(false);
  const hasTrackedInitialStateRef = useRef(false);
  const previousSyncTokenRef = useRef(syncToken.trim());
  const syncSnapshotRef = useRef<SyncState>({
    sessions,
    activeSessionId,
    updatedAt: documentUpdatedAt,
  });

  // Repair active session ID if not in sessions list
  useEffect(() => {
    if (!sessions.find((session) => session.id === activeSessionId)) {
      repairingActiveSessionRef.current = true;
      setActiveSessionId(sessions[0].id);
    }
  }, [sessions, activeSessionId]);

  // Persist sessions, active ID, and sync timestamp
  useEffect(() => {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
    localStorage.setItem(ACTIVE_SESSION_KEY, activeSessionId);
    localStorage.setItem(SYNC_UPDATED_AT_KEY, String(documentUpdatedAt));
  }, [sessions, activeSessionId, documentUpdatedAt]);

  // Persist sync token
  useEffect(() => {
    const trimmed = syncToken.trim();
    if (trimmed) {
      localStorage.setItem(SYNC_TOKEN_KEY, trimmed);
    } else {
      localStorage.removeItem(SYNC_TOKEN_KEY);
    }
  }, [syncToken]);

  // Keep snapshot ref up to date
  useEffect(() => {
    syncSnapshotRef.current = {
      sessions,
      activeSessionId,
      updatedAt: documentUpdatedAt,
    };
  }, [sessions, activeSessionId, documentUpdatedAt]);

  // Track user edits
  useEffect(() => {
    if (!hasTrackedInitialStateRef.current) {
      hasTrackedInitialStateRef.current = true;
      return;
    }

    if (repairingActiveSessionRef.current) {
      repairingActiveSessionRef.current = false;
      return;
    }

    if (applyingRemoteStateRef.current) {
      applyingRemoteStateRef.current = false;
      return;
    }

    setDocumentUpdatedAt(Date.now());
  }, [sessions, activeSessionId]);

  // Initial non-trivial state tracking
  useEffect(() => {
    const trimmed = syncToken.trim();
    const previousTrimmed = previousSyncTokenRef.current;

    if (trimmed && !previousTrimmed && documentUpdatedAt === 0 && !isTrivialState(sessions, activeSessionId)) {
      setDocumentUpdatedAt(Date.now());
    }

    previousSyncTokenRef.current = trimmed;
  }, [syncToken, sessions, activeSessionId, documentUpdatedAt]);

  const updateActiveSession = useCallback(
    (updater: (session: Session) => Session) => {
      setSessions((prev) => {
        let changed = false;
        const next = prev.map((session) => {
          if (session.id !== activeSessionId) {
            return session;
          }

          const nextSession = updater(session);
          if (nextSession === session) {
            return session;
          }

          changed = true;
          return { ...nextSession, updatedAt: Date.now() };
        });
        return changed ? next : prev;
      });
    },
    [activeSessionId]
  );

  const applyRemoteState = useCallback((state: SyncState) => {
    const normalizedSessions = normalizeSessions(state.sessions, state.updatedAt);
    const nextActiveSessionId = normalizedSessions.some((session) => session.id === state.activeSessionId)
      ? state.activeSessionId
      : normalizedSessions[0].id;

    applyingRemoteStateRef.current = true;
    startTransition(() => {
      setSessions(normalizedSessions);
      setActiveSessionId(nextActiveSessionId);
      setDocumentUpdatedAt(state.updatedAt);
    });
  }, []);

  const syncNow = useCallback(async () => {
    const token = syncToken.trim();
    if (!token) {
      setSyncStatus('Sync disabled. Add a token to enable sync.');
      return;
    }
    if (token.length < MIN_TOKEN_LENGTH) {
      setSyncStatus(`Sync token must be at least ${MIN_TOKEN_LENGTH} characters.`);
      return;
    }

    if (!isOnline) {
      setSyncStatus('Offline. Changes stay local until you reconnect.');
      return;
    }

    setIsSyncing(true);
    setSyncStatus('Syncing...');

    try {
      const localState = syncSnapshotRef.current;
      const remoteState = await pullSyncState(token);
      let resolvedState = remoteState;

      if (!remoteState || localState.updatedAt > remoteState.updatedAt) {
        resolvedState = await pushSyncState(token, localState);
      }

      if (resolvedState && resolvedState.updatedAt > localState.updatedAt) {
        applyRemoteState(resolvedState);
      }

      setSyncStatus(
        `Synced at ${new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}.`
      );
    } catch {
      setSyncStatus('Sync failed. Check your connection or token.');
    } finally {
      setIsSyncing(false);
    }
  }, [applyRemoteState, isOnline, syncToken]);

  // Periodic automatic sync
  useEffect(() => {
    const token = syncToken.trim();
    if (!token || token.length < MIN_TOKEN_LENGTH) {
      return;
    }

    void syncNow();
    const interval = window.setInterval(() => {
      void syncNow();
    }, 15000);

    return () => window.clearInterval(interval);
  }, [syncNow, syncToken]);

  const handleAddTab = useCallback(() => {
    const newSession = createSession(`Game ${sessions.length + 1}`);
    setSessions((prev) => [...prev, newSession]);
    setActiveSessionId(newSession.id);
  }, [sessions.length]);

  const handleCloseTab = useCallback(
    (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (sessions.length === 1) return;
      const index = sessions.findIndex((s) => s.id === id);
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      if (activeSessionId === id) {
        const nextActive = remaining[Math.min(index, remaining.length - 1)];
        setActiveSessionId(nextActive.id);
      }
    },
    [activeSessionId, sessions]
  );

  const handleRenameTab = useCallback((id: string, newName: string) => {
    const timestamp = Date.now();
    setSessions((prev) =>
      prev.map((session) =>
        session.id === id ? { ...session, name: newName, updatedAt: timestamp } : session
      )
    );
  }, []);

  const handleExportSessions = useCallback(() => {
    const backup: SessionBackupFile = {
      version: 1,
      exportedAt: new Date().toISOString(),
      state: {
        sessions,
        activeSessionId,
      },
    };

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');

    anchor.href = url;
    anchor.download = `carlzen-backup-${stamp}.json`;
    anchor.click();

    URL.revokeObjectURL(url);
    setSyncStatus('Backup exported.');
  }, [activeSessionId, sessions]);

  const handleImportSessions = useCallback(async (file: File) => {
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as SessionBackupFile | Session[];
      const importedState =
        Array.isArray(parsed)
          ? { sessions: parsed, activeSessionId: parsed[0]?.id ?? '' }
          : parsed.state;

      const normalizedSessions = normalizeSessions(importedState?.sessions);
      const nextActiveSessionId = normalizedSessions.some(
        (session) => session.id === importedState?.activeSessionId
      )
        ? importedState.activeSessionId
        : normalizedSessions[0].id;

      startTransition(() => {
        setSessions(normalizedSessions);
        setActiveSessionId(nextActiveSessionId);
        setDocumentUpdatedAt(Date.now());
      });

      setSyncStatus(`Imported ${normalizedSessions.length} game${normalizedSessions.length === 1 ? '' : 's'}.`);
    } catch (error) {
      console.error('Failed to import sessions:', error);
      setSyncStatus('Import failed. Use a CarlZen backup JSON file.');
    }
  }, []);

  return {
    sessions,
    setSessions,
    activeSessionId,
    setActiveSessionId,
    syncToken,
    setSyncToken,
    syncStatus,
    setSyncStatus,
    isSyncing,
    documentUpdatedAt,
    setDocumentUpdatedAt,
    updateActiveSession,
    syncNow,
    handleAddTab,
    handleCloseTab,
    handleRenameTab,
    handleExportSessions,
    handleImportSessions,
  };
}
