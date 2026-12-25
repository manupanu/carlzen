import { useState, useEffect, useRef, useCallback, startTransition } from 'react';
import { Chess } from 'chess.js';
import type { HistEntry, Session } from './SessionTabs';
import {
  START_FEN,
  createSession,
  isTrivialState,
  isValidFen,
  normalizeSession,
  normalizeSessions,
  type ParsedPgnGame,
} from './sessions';
import {
  pushSyncState,
  pullSyncState,
  type CoachPreferences,
  type SyncState,
} from './sync';
import type { DrillItem } from './drills';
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

export interface UseGameSessionSyncOptions {
  drills?: DrillItem[];
  onMergeRemoteDrills?: (remoteDrills: DrillItem[]) => void;
  preferences?: CoachPreferences;
  onApplyRemotePreferences?: (remotePrefs: CoachPreferences) => void;
}

function cleanHeader(value: string | undefined): string {
  const trimmed = value?.trim() ?? '';
  return trimmed && trimmed !== '?' && trimmed !== '-' ? trimmed : '';
}

function formatParsedGameName(game: ParsedPgnGame, index: number): string {
  const white = cleanHeader(game.headers?.White);
  const black = cleanHeader(game.headers?.Black);
  const event = cleanHeader(game.headers?.Event);
  if (white && black) return `${white} vs ${black}`;
  if (event) return event;
  const title = game.title?.trim();
  if (title) return title;
  return `Imported Game ${index + 1}`;
}

function buildSessionFromParsedPgn(game: ParsedPgnGame, index: number, timestamp: number): Session {
  const startFen = isValidFen(game.startFen) ? game.startFen : START_FEN;
  const chess = new Chess(startFen);
  const undoStack: HistEntry[] = [];
  let lastMove: { from: string; to: string } | null = game.lastMove ?? null;

  for (const san of game.moves) {
    const prevFen = chess.fen();
    try {
      const played = chess.move(san);
      undoStack.push({ fen: prevFen, san: played.san });
      lastMove = { from: played.from, to: played.to };
    } catch {
      break;
    }
  }

  return createSession(
    formatParsedGameName(game, index),
    {
      id: `${timestamp.toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`,
      fen: chess.fen(),
      undoStack,
      redoStack: [],
      lastMove,
    },
    timestamp
  );
}

export function useGameSessionSync(isOnline: boolean, options?: UseGameSessionSyncOptions) {
  const drills = options?.drills;
  const preferences = options?.preferences;
  const onMergeRemoteDrills = options?.onMergeRemoteDrills;
  const onApplyRemotePreferences = options?.onApplyRemotePreferences;

  const drillsKey = drills !== undefined ? JSON.stringify(drills) : undefined;
  const preferencesKey = preferences !== undefined ? JSON.stringify(preferences) : undefined;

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
  const hasTrackedInitialExtrasRef = useRef(false);
  const syncInFlightRef = useRef(false);
  const syncTokenRef = useRef(syncToken.trim());
  const sessionsRef = useRef(sessions);
  const activeSessionIdRef = useRef(activeSessionId);
  const previousSyncTokenRef = useRef(syncToken.trim());
  const prevDrillsKeyRef = useRef<string | undefined>(drillsKey);
  const prevPreferencesKeyRef = useRef<string | undefined>(preferencesKey);
  const lastRemoteDrillsKeyRef = useRef<string | undefined>(undefined);
  const lastRemotePreferencesKeyRef = useRef<string | undefined>(undefined);
  const lastRemoteAppliedAtRef = useRef<number | null>(null);
  const onMergeRemoteDrillsRef = useRef(onMergeRemoteDrills);
  const onApplyRemotePreferencesRef = useRef(onApplyRemotePreferences);
  const syncSnapshotRef = useRef<SyncState>({
    sessions,
    activeSessionId,
    updatedAt: documentUpdatedAt,
    ...(drills !== undefined ? { drills } : {}),
    ...(preferences !== undefined ? { preferences } : {}),
  });

  useEffect(() => {
    onMergeRemoteDrillsRef.current = onMergeRemoteDrills;
  }, [onMergeRemoteDrills]);

  useEffect(() => {
    onApplyRemotePreferencesRef.current = onApplyRemotePreferences;
  }, [onApplyRemotePreferences]);

  // Repair active session ID if not in sessions list
  useEffect(() => {
    if (!sessions.find((session) => session.id === activeSessionId)) {
      repairingActiveSessionRef.current = true;
      setActiveSessionId(sessions[0].id);
    }
  }, [sessions, activeSessionId]);

  // Persist sessions, active ID, and sync timestamp
  useEffect(() => {
    try {
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
      localStorage.setItem(ACTIVE_SESSION_KEY, activeSessionId);
      localStorage.setItem(SYNC_UPDATED_AT_KEY, String(documentUpdatedAt));
    } catch (error) {
      console.error('Failed to persist sessions to localStorage:', error);
    }
  }, [sessions, activeSessionId, documentUpdatedAt]);

  // Persist sync token
  useEffect(() => {
    const trimmed = syncToken.trim();
    syncTokenRef.current = trimmed;
    try {
      if (trimmed) {
        localStorage.setItem(SYNC_TOKEN_KEY, trimmed);
      } else {
        localStorage.removeItem(SYNC_TOKEN_KEY);
      }
    } catch (error) {
      console.error('Failed to persist sync token to localStorage:', error);
    }
  }, [syncToken]);

  // Keep snapshot ref up to date
  useEffect(() => {
    sessionsRef.current = sessions;
    activeSessionIdRef.current = activeSessionId;
    syncSnapshotRef.current = {
      sessions,
      activeSessionId,
      updatedAt: documentUpdatedAt,
      ...(drills !== undefined ? { drills } : {}),
      ...(preferences !== undefined ? { preferences } : {}),
    };
  }, [sessions, activeSessionId, documentUpdatedAt, drills, preferences]);

  // Track user edits to sessions / active tab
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

    lastRemoteAppliedAtRef.current = null;
    setDocumentUpdatedAt((prev) => Math.max(Date.now(), prev + 1));
  }, [sessions, activeSessionId]);

  // Track user edits to drills / preferences (ignoring remote-applied echoes)
  useEffect(() => {
    if (!hasTrackedInitialExtrasRef.current) {
      hasTrackedInitialExtrasRef.current = true;
      prevDrillsKeyRef.current = drillsKey;
      prevPreferencesKeyRef.current = preferencesKey;
      return;
    }

    const drillsChanged = drillsKey !== prevDrillsKeyRef.current;
    const prefsChanged = preferencesKey !== prevPreferencesKeyRef.current;
    prevDrillsKeyRef.current = drillsKey;
    prevPreferencesKeyRef.current = preferencesKey;

    if (!drillsChanged && !prefsChanged) {
      return;
    }

    const isRemoteDrillsEcho =
      drillsChanged &&
      drillsKey !== undefined &&
      drillsKey === lastRemoteDrillsKeyRef.current;
    const isRemotePrefsEcho =
      prefsChanged &&
      preferencesKey !== undefined &&
      preferencesKey === lastRemotePreferencesKeyRef.current;

    if (isRemoteDrillsEcho) {
      lastRemoteDrillsKeyRef.current = undefined;
    }
    if (isRemotePrefsEcho) {
      lastRemotePreferencesKeyRef.current = undefined;
    }

    const hasLocalDrillsChange = drillsChanged && !isRemoteDrillsEcho;
    const hasLocalPrefsChange = prefsChanged && !isRemotePrefsEcho;

    if (hasLocalDrillsChange || hasLocalPrefsChange) {
      lastRemoteAppliedAtRef.current = null;
      setDocumentUpdatedAt((prev) => Math.max(Date.now(), prev + 1));
    }
  }, [drillsKey, preferencesKey]);

  // Initial non-trivial state tracking
  useEffect(() => {
    const trimmed = syncToken.trim();
    const previousTrimmed = previousSyncTokenRef.current;
    const hasLocalExtras = Boolean(drills && drills.length > 0);

    if (
      trimmed &&
      !previousTrimmed &&
      documentUpdatedAt === 0 &&
      (!isTrivialState(sessions, activeSessionId) || hasLocalExtras)
    ) {
      setDocumentUpdatedAt(Date.now());
    }

    previousSyncTokenRef.current = trimmed;
  }, [syncToken, sessions, activeSessionId, documentUpdatedAt, drills]);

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
    lastRemoteAppliedAtRef.current = state.updatedAt;
    startTransition(() => {
      setSessions(normalizedSessions);
      setActiveSessionId(nextActiveSessionId);
      setDocumentUpdatedAt(state.updatedAt);
    });

    if (state.drills !== undefined) {
      lastRemoteDrillsKeyRef.current = JSON.stringify(state.drills);
      onMergeRemoteDrillsRef.current?.(state.drills);
    }

    if (state.preferences !== undefined) {
      lastRemotePreferencesKeyRef.current = JSON.stringify(state.preferences);
      onApplyRemotePreferencesRef.current?.(state.preferences);
    }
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

    if (syncInFlightRef.current) {
      return;
    }

    syncInFlightRef.current = true;
    setIsSyncing(true);
    setSyncStatus('Syncing...');

    try {
      const localState = syncSnapshotRef.current;
      const remoteState = await pullSyncState(token);
      if (syncTokenRef.current !== token) {
        return;
      }

      let resolvedState = remoteState;

      if (!remoteState || localState.updatedAt > remoteState.updatedAt) {
        resolvedState = await pushSyncState(token, localState);
        if (syncTokenRef.current !== token) {
          return;
        }
      }

      // Only apply remote state if no newer local edit occurred while requests were in flight.
      if (resolvedState && resolvedState.updatedAt > syncSnapshotRef.current.updatedAt) {
        applyRemoteState(resolvedState);
      }

      setSyncStatus(
        `Synced at ${new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}.`
      );
    } catch {
      if (syncTokenRef.current === token) {
        setSyncStatus('Sync failed. Check your connection or token.');
      }
    } finally {
      syncInFlightRef.current = false;
      setIsSyncing(false);
    }
  }, [applyRemoteState, isOnline, syncToken]);

  // Periodic automatic sync
  useEffect(() => {
    const token = syncToken.trim();
    if (token.length < MIN_TOKEN_LENGTH) {
      if (!token) {
        const timer = window.setTimeout(() => {
          setSyncStatus('Sync disabled. Add a token to enable sync.');
        }, 0);
        return () => window.clearTimeout(timer);
      }
      return;
    }

    void syncNow();
    const interval = window.setInterval(() => {
      void syncNow();
    }, 15000);

    return () => window.clearInterval(interval);
  }, [syncNow, syncToken]);

  // Debounced sync after local edits
  useEffect(() => {
    const token = syncToken.trim();
    if (
      !isOnline ||
      token.length < MIN_TOKEN_LENGTH ||
      documentUpdatedAt === 0 ||
      documentUpdatedAt === lastRemoteAppliedAtRef.current
    ) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      void syncNow();
    }, 800);

    return () => window.clearTimeout(timeoutId);
  }, [syncToken, documentUpdatedAt, isOnline, syncNow]);

  const handleAddTab = useCallback(() => {
    const newSession = createSession(`Game ${sessionsRef.current.length + 1}`);
    setSessions((prev) => [...prev, newSession]);
    setActiveSessionId(newSession.id);
  }, []);

  const loadParsedPgnGames = useCallback((games: ParsedPgnGame[]) => {
    if (!Array.isArray(games) || games.length === 0) return;

    const now = Date.now();
    const created = games.map((game, index) => buildSessionFromParsedPgn(game, index, now));
    const currentSessions = sessionsRef.current;
    const currentActiveId = activeSessionIdRef.current || currentSessions[0]?.id || '';
    const replaceTrivial = isTrivialState(currentSessions, currentActiveId);

    setSessions((prev) => (replaceTrivial ? created : [...prev, ...created]));
    setActiveSessionId(created[0].id);
  }, []);

  const handleCloseTab = useCallback(
    (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (sessions.length <= 1) return;
      const closing = sessions.find((s) => s.id === id);
      if (
        closing &&
        (closing.undoStack.length > 0 || closing.redoStack.length > 0) &&
        !window.confirm(`Close "${closing.name}"? Its moves will be lost.`)
      ) {
        return;
      }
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

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSyncStatus('Backup exported.');
  }, [activeSessionId, sessions]);

  const handleImportSessions = useCallback(async (file: File) => {
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as SessionBackupFile | Session[];
      const importedState =
        Array.isArray(parsed)
          ? { sessions: parsed, activeSessionId: parsed[0]?.id ?? '' }
          : parsed?.state;

      if (
        !Array.isArray(importedState?.sessions) ||
        !importedState.sessions.some((s, idx) => normalizeSession(s, idx) !== null)
      ) {
        throw new Error('No valid sessions found in backup file');
      }

      const normalizedSessions = normalizeSessions(importedState.sessions);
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
    loadParsedPgnGames,
    handleCloseTab,
    handleRenameTab,
    handleExportSessions,
    handleImportSessions,
  };
}
