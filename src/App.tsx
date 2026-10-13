import { startTransition, useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess, type Square } from 'chess.js';
import { FaCopy } from 'react-icons/fa';
import { Engine } from './engine';
import { getCoachFeedback, type CoachLine } from './ai';
import { pushSyncState, pullSyncState, type SyncState } from './sync';
import { Sidebar } from './Sidebar';
import { BoardControls } from './BoardControls';
import { MIN_TOKEN_LENGTH, SettingsSheet } from './SettingsSheet';
import { SessionTabs, type HistEntry, type Session } from './SessionTabs';
import { applyLivePosition } from './live/applyPosition';
import { describeReview, grade, movePlayed, winShareLost, type WhiteScore } from './live/review';
import type { LivePosition } from './live/controller';
import { LivePanel } from './live/LivePanel';
import { useLiveController } from './live/useLiveController';
import { PromotionModal } from './PromotionModal';
import type { EngineLineDisplay } from './CoachPanel';
import {
  START_FEN,
  cpToPercent,
  createSession,
  isSamePvLine,
  isTrivialState,
  normalizeSessions,
  uciLineToSan,
  uciToSan,
  type MultiPvLine,
} from './sessions';
import './App.css';

const AI_COACH_KEY = 'carlzen_ai_coach';
const SESSIONS_KEY = 'carlzen_sessions';
const ACTIVE_SESSION_KEY = 'carlzen_active_session';
const SYNC_TOKEN_KEY = 'carlzen_sync_token';
const SYNC_UPDATED_AT_KEY = 'carlzen_sync_updated_at';
const ENGINE_DEPTH_KEY = 'carlzen_engine_depth';
const ENGINE_ELO_KEY = 'carlzen_engine_elo';
const WELCOME_DISMISSED_KEY = 'carlzen_welcome_dismissed';
const PREVIEW_ENGINE_DEPTH = 4;
/** While following a shared screen, the AI coach waits until the position has stayed put this long. */
const LIVE_COACH_DELAY_MS = 2000;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface SessionBackupFile {
  version: 1;
  exportedAt: string;
  state: {
    sessions: Session[];
    activeSessionId: string;
  };
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

function App() {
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
  const [activeSessionId, setActiveSessionId] = useState<string>(() => localStorage.getItem(ACTIVE_SESSION_KEY) || '');
  const [syncToken, setSyncToken] = useState(() => localStorage.getItem(SYNC_TOKEN_KEY) || '');
  const [documentUpdatedAt, setDocumentUpdatedAt] = useState<number>(() => {
    const saved = Number(localStorage.getItem(SYNC_UPDATED_AT_KEY));
    return Number.isFinite(saved) && saved >= 0 ? saved : 0;
  });

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId) || sessions[0],
    [sessions, activeSessionId]
  );

  const game = useMemo(() => new Chess(activeSession.fen), [activeSession.fen]);
  const undoStack = activeSession.undoStack;
  const redoStack = activeSession.redoStack;
  const lastMove = activeSession.lastMove || null;
  const boardOrientation = activeSession.orientation || 'white';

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

  const handleLivePosition = useCallback(
    (position: LivePosition) => {
      updateActiveSession((session) =>
        applyLivePosition(session, position.fen, position.flipped ? 'black' : 'white')
      );
    },
    [updateActiveSession]
  );
  const { controller: liveController, state: liveState } = useLiveController(handleLivePosition);

  // Grades for played moves: remember how each position was evaluated, and when the position after a move
  // has been analysed, compare the two evaluations.
  const liveSharingRef = useRef(false);
  const coachTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    liveSharingRef.current = liveState.sharing;
  }, [liveState.sharing]);
  useEffect(() => () => clearTimeout(coachTimerRef.current), []);

  const analysedRef = useRef(new Map<string, { score: WhiteScore; bestUci?: string }>());
  const latestTopRef = useRef<{ fen: string; score: WhiteScore; bestUci?: string } | null>(null);
  const recordAnalysis = useCallback(
    (fen: string, score: WhiteScore, bestUci?: string) => {
      const key = (f: string) => f.split(' ').slice(0, 2).join(' ');
      const analysed = analysedRef.current;
      analysed.set(key(fen), { score, bestUci });
      if (analysed.size > 80) {
        analysed.delete(analysed.keys().next().value as string);
      }

      updateActiveSession((session) => {
        const last = session.undoStack.at(-1);
        if (!last || last.review || key(session.fen) !== key(fen)) {
          return session;
        }
        const before = analysed.get(key(last.fen));
        const played = before ? movePlayed(last.fen, fen) : null;
        if (!before || !played) {
          return session;
        }

        const lost = winShareLost(last.fen, before.score, score);
        const bestSan =
          before.bestUci && before.bestUci !== played.uci ? uciToSan(last.fen, before.bestUci) : undefined;
        const review = {
          grade: grade(lost, played.uci === before.bestUci),
          lostPct: Math.round(lost * 100),
          ...(bestSan ? { bestSan } : {}),
        };
        return { ...session, undoStack: [...session.undoStack.slice(0, -1), { ...last, review }] };
      });
    },
    [updateActiveSession]
  );
  const recordAnalysisRef = useRef(recordAnalysis);
  useEffect(() => {
    recordAnalysisRef.current = recordAnalysis;
  });

  const [fenInput, setFenInput] = useState('');
  const [fenError, setFenError] = useState('');
  const [isEngineReady, setIsEngineReady] = useState(false);
  const [bestMoveUCI, setBestMoveUCI] = useState('');
  const [bestMoveSAN, setBestMoveSAN] = useState('');
  const [evaluation, setEvaluation] = useState('');
  const [evalPercent, setEvalPercent] = useState(50);
  const [engineScore, setEngineScore] = useState<{ cp?: number; mate?: number } | null>(null);
  const [engineDepth, setEngineDepth] = useState(() => {
    const saved = Number(localStorage.getItem(ENGINE_DEPTH_KEY));
    return Number.isFinite(saved) && saved >= 1 && saved <= 25 ? saved : 18;
  });
  // null = full strength; otherwise the playing strength the suggested move is limited to
  const [engineElo, setEngineElo] = useState<number | null>(() => {
    const saved = Number(localStorage.getItem(ENGINE_ELO_KEY));
    return Number.isFinite(saved) && saved > 0 ? saved : null;
  });
  const [eloRange, setEloRange] = useState({ min: 1320, max: 3190 });
  const [multiPvs, setMultiPvs] = useState<MultiPvLine[]>([]);
  const [coachAdvice, setCoachAdvice] = useState('');
  const [isCoaching, setIsCoaching] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStatus, setAnalysisStatus] = useState('');
  const [analysisDepth, setAnalysisDepth] = useState(0);
  const [analysisStage, setAnalysisStage] = useState<'idle' | 'preview' | 'full'>('idle');
  const [aiCoachEnabled, setAiCoachEnabled] = useState(() => {
    const saved = localStorage.getItem(AI_COACH_KEY);
    return saved !== null ? saved === 'true' : false;
  });
  const [copied, setCopied] = useState(false);
  const [copiedPgn, setCopiedPgn] = useState(false);
  const [syncStatus, setSyncStatus] = useState('Sync disabled. Add a token to enable sync.');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [isSettingsOpen, setIsSettingsOpen] = useState(() => localStorage.getItem(WELCOME_DISMISSED_KEY) !== 'true');
  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string } | null>(null);

  const engineRef = useRef<Engine | null>(null);
  const gameFenRef = useRef(game.fen());
  const abortControllerRef = useRef<AbortController | null>(null);
  const engineDepthRef = useRef(engineDepth);
  const aiCoachEnabledRef = useRef(aiCoachEnabled);
  const engineScoreRef = useRef(engineScore);
  const multiPvsRef = useRef(multiPvs);
  const evaluationRef = useRef(evaluation);
  const isOnlineRef = useRef(isOnline);
  const moveHistoryRef = useRef<string[]>([]);
  const activeSearchIdRef = useRef(0);
  const coachRequestIdRef = useRef(0);
  const coachPositionKeyRef = useRef('');
  const analysisTargetDepthRef = useRef(engineDepth);
  const analysisPreviewDepthRef = useRef(Math.min(engineDepth, PREVIEW_ENGINE_DEPTH));
  const analysisFenRef = useRef(game.fen());
  const analysisNeedsFullSearchRef = useRef(false);
  const applyingRemoteStateRef = useRef(false);
  const repairingActiveSessionRef = useRef(false);
  const hasTrackedInitialStateRef = useRef(false);
  const previousSyncTokenRef = useRef(syncToken.trim());
  const syncSnapshotRef = useRef<SyncState>({
    sessions,
    activeSessionId,
    updatedAt: documentUpdatedAt,
  });

  useEffect(() => {
    if (!sessions.find((session) => session.id === activeSessionId)) {
      repairingActiveSessionRef.current = true;
      setActiveSessionId(sessions[0].id);
    }
  }, [sessions, activeSessionId]);

  useEffect(() => {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
    localStorage.setItem(ACTIVE_SESSION_KEY, activeSessionId);
    localStorage.setItem(SYNC_UPDATED_AT_KEY, String(documentUpdatedAt));
  }, [sessions, activeSessionId, documentUpdatedAt]);

  useEffect(() => {
    const trimmed = syncToken.trim();
    if (trimmed) {
      localStorage.setItem(SYNC_TOKEN_KEY, trimmed);
    } else {
      localStorage.removeItem(SYNC_TOKEN_KEY);
    }
  }, [syncToken]);

  useEffect(() => {
    syncSnapshotRef.current = {
      sessions,
      activeSessionId,
      updatedAt: documentUpdatedAt,
    };
  }, [sessions, activeSessionId, documentUpdatedAt]);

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

  useEffect(() => {
    const trimmed = syncToken.trim();
    const previousTrimmed = previousSyncTokenRef.current;

    if (trimmed && !previousTrimmed && documentUpdatedAt === 0 && !isTrivialState(sessions, activeSessionId)) {
      setDocumentUpdatedAt(Date.now());
    }

    previousSyncTokenRef.current = trimmed;
  }, [syncToken, sessions, activeSessionId, documentUpdatedAt]);

  useEffect(() => {
    gameFenRef.current = game.fen();
  }, [game]);

  useEffect(() => {
    engineDepthRef.current = engineDepth;
  }, [engineDepth]);

  useEffect(() => {
    aiCoachEnabledRef.current = aiCoachEnabled;
  }, [aiCoachEnabled]);

  useEffect(() => {
    engineScoreRef.current = engineScore;
  }, [engineScore]);

  useEffect(() => {
    multiPvsRef.current = multiPvs;
  }, [multiPvs]);

  useEffect(() => {
    evaluationRef.current = evaluation;
  }, [evaluation]);

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  useEffect(() => {
    localStorage.setItem(AI_COACH_KEY, String(aiCoachEnabled));
    if (!aiCoachEnabled) {
      abortControllerRef.current?.abort();
      coachPositionKeyRef.current = '';
      setCoachAdvice('');
      setIsCoaching(false);
    }
  }, [aiCoachEnabled]);

  useEffect(() => {
    localStorage.setItem(ENGINE_DEPTH_KEY, String(engineDepth));
  }, [engineDepth]);

  useEffect(() => {
    localStorage.setItem(ENGINE_ELO_KEY, engineElo === null ? '' : String(engineElo));
    engineRef.current?.setStrength(engineElo);
  }, [engineElo, isEngineReady]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPromptEvent(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setInstallPromptEvent(null);
      setSyncStatus('CarlZen installed successfully.');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const prepareAnalysisSearch = useCallback((fen: string, depth: number, statusLabel: string) => {
    analysisTargetDepthRef.current = depth;
    analysisFenRef.current = fen;
    analysisPreviewDepthRef.current = depth > PREVIEW_ENGINE_DEPTH ? PREVIEW_ENGINE_DEPTH : depth;
    analysisNeedsFullSearchRef.current = depth > PREVIEW_ENGINE_DEPTH;
    setAnalysisStatus(statusLabel);
    setAnalysisDepth(0);
    setAnalysisStage('preview');
    setIsAnalyzing(true);
  }, []);

  const fetchCoachingAdvice = useCallback(async (fen: string, move: string, moveUci?: string) => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = new AbortController();
    const requestId = coachRequestIdRef.current + 1;
    coachRequestIdRef.current = requestId;
    setIsCoaching(true);

    if (!isOnlineRef.current) {
      setCoachAdvice('AI Coach is unavailable offline. Please rely on local Stockfish evaluation.');
      setIsCoaching(false);
      return;
    }

    const topLines: CoachLine[] = multiPvsRef.current
      .slice()
      .sort((a, b) => a.multipv - b.multipv)
      .map((line) => ({
        rank: line.multipv,
        cp: line.cp,
        mate: line.mate,
        uci: line.pv.slice(0, 6),
        san: uciLineToSan(fen, line.pv.slice(0, 6)),
      }));

    let receivedChunk = false;

    try {
      await getCoachFeedback(
        {
          fen,
          move,
          moveUci,
          evaluation: evaluationRef.current,
          scoreCp: engineScoreRef.current?.cp,
          scoreMate: engineScoreRef.current?.mate,
          engineDepth: engineDepthRef.current,
          topLines,
          recentMoves: moveHistoryRef.current.slice(-8),
        },
        (chunk) => {
          if (coachRequestIdRef.current !== requestId) {
            return;
          }

          if (!receivedChunk) {
            receivedChunk = true;
            setCoachAdvice(chunk);
            return;
          }

          setCoachAdvice((prev) => prev + chunk);
        },
        abortControllerRef.current.signal
      );
    } catch (error) {
      if (abortControllerRef.current.signal.aborted || coachRequestIdRef.current !== requestId) {
        return;
      }

      console.error('Failed to fetch coaching advice:', error);
      coachPositionKeyRef.current = '';
      setCoachAdvice('AI Coach is unavailable right now.');
    } finally {
      if (coachRequestIdRef.current === requestId) {
        setIsCoaching(false);
      }
    }
  }, []);

  const requestCoachingAdvice = useCallback(
    (fen: string, move: string, moveUci: string | undefined) => {
      if (!aiCoachEnabledRef.current || coachPositionKeyRef.current === fen) {
        return;
      }

      const run = () => {
        if (!aiCoachEnabledRef.current || coachPositionKeyRef.current === fen) {
          return;
        }
        coachPositionKeyRef.current = fen;
        void fetchCoachingAdvice(fen, move, moveUci);
      };

      clearTimeout(coachTimerRef.current);
      if (liveSharingRef.current) {
        // following a screen: only explain a position once it has stayed on the board for a moment
        coachTimerRef.current = setTimeout(() => {
          if (gameFenRef.current === fen) {
            run();
          }
        }, LIVE_COACH_DELAY_MS);
      } else {
        run();
      }
    },
    [fetchCoachingAdvice]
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
    } catch (error: unknown) {
      console.error('Failed to sync sessions:', error);
      setSyncStatus(error instanceof Error ? error.message : 'Sync failed. Check the server logs and try again.');
    } finally {
      setIsSyncing(false);
    }
  }, [applyRemoteState, isOnline, syncToken]);

  useEffect(() => {
    const token = syncToken.trim();
    if (token.length < MIN_TOKEN_LENGTH) {
      if (!token) {
        setSyncStatus('Sync disabled. Add a token to enable sync.');
      }
      return;
    }

    void syncNow();
    const intervalId = window.setInterval(() => {
      void syncNow();
    }, 15000);

    return () => window.clearInterval(intervalId);
  }, [syncToken, syncNow]);

  useEffect(() => {
    if (isOnline && syncToken.trim().length >= MIN_TOKEN_LENGTH) {
      void syncNow();
    }
  }, [isOnline, syncNow, syncToken]);

  useEffect(() => {
    const token = syncToken.trim();
    if (token.length < MIN_TOKEN_LENGTH || documentUpdatedAt === 0) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      void syncNow();
    }, 800);

    return () => window.clearTimeout(timeoutId);
  }, [syncToken, documentUpdatedAt, syncNow]);

  useEffect(() => {
    engineRef.current = new Engine((msg) => {
      if (msg.type === 'ready') {
        setIsEngineReady(true);
        if (engineRef.current) {
          setEloRange({ ...engineRef.current.eloRange });
        }
      } else if (msg.type === 'bestmove') {
        if (msg.searchId !== activeSearchIdRef.current) {
          return;
        }

        const uciMove = msg.data;
        setBestMoveUCI(uciMove);
        let resolvedMoveText = uciMove;

        try {
          resolvedMoveText = uciToSan(gameFenRef.current, uciMove);
          setBestMoveSAN(resolvedMoveText);
        } catch {
          console.error('Invalid move from engine:', uciMove);
          setBestMoveSAN(uciMove);
        }

        if (analysisNeedsFullSearchRef.current && analysisTargetDepthRef.current > analysisPreviewDepthRef.current) {
          analysisNeedsFullSearchRef.current = false;
          setAnalysisStatus(`Refining to depth ${analysisTargetDepthRef.current}…`);
          setAnalysisStage('full');
          setAnalysisDepth(0);
          setIsAnalyzing(true);

          const nextSearchId = activeSearchIdRef.current + 1;
          activeSearchIdRef.current = nextSearchId;
          engineRef.current?.evaluatePosition(
            analysisFenRef.current,
            analysisTargetDepthRef.current,
            nextSearchId
          );
        } else {
          requestCoachingAdvice(gameFenRef.current, resolvedMoveText, uciMove);
          const top = latestTopRef.current;
          if (top) {
            recordAnalysisRef.current(top.fen, top.score, top.bestUci);
          }
          setIsAnalyzing(false);
          setAnalysisStatus('');
          setAnalysisStage('idle');
          setAnalysisDepth(analysisTargetDepthRef.current);
        }
      } else if (msg.type === 'eval') {
        if (msg.searchId !== activeSearchIdRef.current) {
          return;
        }

        const { cp, mate, multipv, pv, depth } = msg.result;

        if (typeof depth === 'number' && Number.isFinite(depth)) {
          setAnalysisDepth(depth);
        }

        if (pv && multipv) {
          setMultiPvs((prev) => {
            const nextLine: MultiPvLine = { multipv, pv, cp, mate };
            const next = [...prev];
            const idx = next.findIndex((line) => line.multipv === multipv);
            if (idx >= 0) {
              if (isSamePvLine(next[idx], nextLine)) {
                return prev;
              }
              next[idx] = nextLine;
            } else {
              next.push(nextLine);
            }
            return next.sort((left, right) => left.multipv - right.multipv);
          });
        }

        if (multipv === 1 || !multipv) {
          const firstMove = pv?.[0];

          if (firstMove && firstMove.length >= 4) {
            setBestMoveUCI(firstMove);
            try {
              setBestMoveSAN(uciToSan(gameFenRef.current, firstMove));
            } catch {
              setBestMoveSAN(firstMove);
            }
          }

          if (mate !== undefined) {
            const color = mate > 0 ? 'White' : 'Black';
            setEvaluation(`Mate in ${Math.abs(mate)} for ${color}`);
            setEvalPercent(mate > 0 ? 98 : 2);
            setEngineScore({ mate });
          } else if (cp !== undefined) {
            const evalStr = (cp / 100).toFixed(2);
            setEvaluation(cp > 0 ? `+${evalStr}` : evalStr);
            setEvalPercent(cpToPercent(cp));
            setEngineScore({ cp });
          }

          if (mate !== undefined || cp !== undefined) {
            latestTopRef.current = {
              fen: analysisFenRef.current,
              score: mate !== undefined ? { mate } : { cp },
              bestUci: firstMove && firstMove.length >= 4 ? firstMove : undefined,
            };
          }
        }
      }
    });

    return () => engineRef.current?.quit();
  }, [fetchCoachingAdvice, prepareAnalysisSearch, requestCoachingAdvice]);

  useEffect(() => {
    if (!engineRef.current) {
      return;
    }

    engineRef.current.stop();
    abortControllerRef.current?.abort();

    if (game.isGameOver()) {
      setMultiPvs([]);
      setBestMoveUCI('');
      setBestMoveSAN('');
      if (game.isCheckmate()) {
        const winner = game.turn() === 'w' ? 'Black' : 'White';
        setEvaluation(`Checkmate · ${winner} wins`);
        setEvalPercent(winner === 'White' ? 100 : 0);
      } else if (game.isStalemate()) {
        setEvaluation('Stalemate · Draw');
        setEvalPercent(50);
      } else {
        setEvaluation('Draw');
        setEvalPercent(50);
      }
      setIsAnalyzing(false);
      setAnalysisStage('idle');
      setAnalysisStatus('');
      return;
    }

    setMultiPvs([]);
    setBestMoveUCI('');
    setBestMoveSAN('');

    prepareAnalysisSearch(
      game.fen(),
      engineDepthRef.current,
      engineDepthRef.current > PREVIEW_ENGINE_DEPTH
        ? `Previewing at depth ${PREVIEW_ENGINE_DEPTH} of ${engineDepthRef.current}…`
        : `Analyzing position at depth ${engineDepthRef.current}…`
    );

    const timerId = window.setTimeout(() => {
      const searchId = activeSearchIdRef.current + 1;
      activeSearchIdRef.current = searchId;
      engineRef.current?.evaluatePosition(
        game.fen(),
        Math.min(engineDepthRef.current, PREVIEW_ENGINE_DEPTH),
        searchId
      );
    }, 300);

    return () => window.clearTimeout(timerId);
  }, [game, prepareAnalysisSearch]);

  useEffect(() => {
    if (!isEngineReady || !engineRef.current) {
      return;
    }

    engineRef.current.stop();
    prepareAnalysisSearch(
      gameFenRef.current,
      engineDepth,
      engineDepth > PREVIEW_ENGINE_DEPTH
        ? `Previewing at depth ${PREVIEW_ENGINE_DEPTH} of ${engineDepth}…`
        : `Analyzing position at depth ${engineDepth}…`
    );

    const timerId = window.setTimeout(() => {
      const searchId = activeSearchIdRef.current + 1;
      activeSearchIdRef.current = searchId;
      engineRef.current?.evaluatePosition(
        gameFenRef.current,
        Math.min(engineDepth, PREVIEW_ENGINE_DEPTH),
        searchId
      );
    }, 300);

    return () => window.clearTimeout(timerId);
  }, [engineDepth, isEngineReady, prepareAnalysisSearch]);

  const handleAddTab = () => {
    const timestamp = Date.now();
    const newSession = createSession(`Game ${sessions.length + 1}`, {}, timestamp);
    setSessions((prev) => [...prev, newSession]);
    setActiveSessionId(newSession.id);
  };

  const handleCloseTab = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (sessions.length <= 1) {
      return;
    }

    const closing = sessions.find((session) => session.id === id);
    if (closing && (closing.undoStack.length > 0 || closing.redoStack.length > 0) && !window.confirm(`Close "${closing.name}"? Its moves will be lost.`)) {
      return;
    }

    setSessions((prev) => {
      const filtered = prev.filter((session) => session.id !== id);
      if (activeSessionId === id && filtered.length > 0) {
        setActiveSessionId(filtered[filtered.length - 1].id);
      }
      return filtered;
    });
  };

  const handleRenameTab = (id: string, newName: string) => {
    const timestamp = Date.now();
    setSessions((prev) =>
      prev.map((session) =>
        session.id === id ? { ...session, name: newName, updatedAt: timestamp } : session
      )
    );
  };

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) {
      return;
    }

    setSelectedSquare(null);
    setPendingPromotion(null);
    const entry = undoStack[undoStack.length - 1];
    const currentFen = gameFenRef.current;
    updateActiveSession((session) => ({
      ...session,
      fen: entry.fen,
      undoStack: session.undoStack.slice(0, -1),
      redoStack: [{ fen: currentFen, san: entry.san }, ...session.redoStack],
      lastMove: null,
    }));
  }, [undoStack, updateActiveSession]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) {
      return;
    }

    setSelectedSquare(null);
    setPendingPromotion(null);
    const entry = redoStack[0];
    const currentFen = gameFenRef.current;
    updateActiveSession((session) => ({
      ...session,
      fen: entry.fen,
      undoStack: [...session.undoStack, { fen: currentFen, san: entry.san }],
      redoStack: session.redoStack.slice(1),
      lastMove: null,
    }));
  }, [redoStack, updateActiveSession]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) {
        return;
      }

      const isMac = navigator.platform.toUpperCase().includes('MAC');
      const modifier = isMac ? event.metaKey : event.ctrlKey;
      if (!modifier) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === 'z' && event.shiftKey) {
        event.preventDefault();
        handleRedo();
      } else if (key === 'z') {
        event.preventDefault();
        handleUndo();
      } else if (key === 'y') {
        event.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleUndo, handleRedo]);

  const handleFlip = useCallback(() => {
    updateActiveSession((session) => ({
      ...session,
      orientation: session.orientation === 'white' ? 'black' : 'white',
    }));
  }, [updateActiveSession]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (isSettingsOpen || event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handleUndo();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleRedo();
      } else if (event.key.toLowerCase() === 'f') {
        handleFlip();
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleUndo, handleRedo, handleFlip, isSettingsOpen]);

  const handleReset = () => {
    if ((undoStack.length > 0 || redoStack.length > 0) && !window.confirm('Reset this game to the starting position? Its move history will be lost.')) {
      return;
    }
    setSelectedSquare(null);
    setPendingPromotion(null);
    updateActiveSession((session) => ({
      ...session,
      fen: START_FEN,
      undoStack: [],
      redoStack: [],
      lastMove: null,
    }));
    setFenError('');
  };

  useEffect(() => {
    const trimmed = fenInput.trim();
    if (!trimmed) {
      setFenError('');
      return;
    }

    const timer = window.setTimeout(() => {
      try {
        const isPgn = trimmed.startsWith('1.') || trimmed.includes('[Event');
        const newGame = new Chess();
        let initFen = newGame.fen();
        const newUndoStack: HistEntry[] = [];
        let lastMoveObj: { from: string; to: string } | null = null;

        if (isPgn) {
          newGame.loadPgn(trimmed);
          const history = newGame.history({ verbose: true });
          const headers = newGame.header();
          const headerFen = headers.FEN || undefined;
          const temp = new Chess(headerFen);
          initFen = temp.fen();

          for (const move of history) {
            const beforeFen = temp.fen();
            try {
              const played = temp.move(move);
              newUndoStack.push({ fen: beforeFen, san: played.san });
            } catch {
              break;
            }
          }

          if (history.length > 0) {
            const last = history[history.length - 1];
            lastMoveObj = { from: last.from, to: last.to };
          }
        } else {
          newGame.load(trimmed);
          initFen = newGame.fen();
        }

        updateActiveSession((session) => ({
          ...session,
          fen: isPgn ? newGame.fen() : initFen,
          undoStack: newUndoStack,
          redoStack: [],
          lastMove: lastMoveObj,
        }));
        setSelectedSquare(null);
        setPendingPromotion(null);
        setFenError('');
        setFenInput('');
      } catch {
        setFenError('Invalid FEN or PGN string');
      }
    }, 500);

    return () => window.clearTimeout(timer);
  }, [fenInput, updateActiveSession]);

  const handleCopyFen = () => {
    void navigator.clipboard.writeText(game.fen());
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyPgn = () => {
    let tempGame = new Chess();
    if (undoStack.length > 0) {
      tempGame = new Chess(undoStack[0].fen);
      for (const move of undoStack) {
        try {
          tempGame.move(move.san);
        } catch {
          continue;
        }
      }
    } else {
      tempGame = new Chess(game.fen());
    }

    void navigator.clipboard.writeText(tempGame.pgn());
    setCopiedPgn(true);
    window.setTimeout(() => setCopiedPgn(false), 2000);
  };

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
      const nextActiveSessionId = normalizedSessions.some((session) => session.id === importedState?.activeSessionId)
        ? importedState.activeSessionId
        : normalizedSessions[0].id;

      startTransition(() => {
        setSessions(normalizedSessions);
        setActiveSessionId(nextActiveSessionId);
        setDocumentUpdatedAt(Date.now());
      });

      setSyncStatus(`Imported ${normalizedSessions.length} game${normalizedSessions.length === 1 ? '' : 's'}.`);
      setFenError('');
    } catch (error) {
      console.error('Failed to import sessions:', error);
      setSyncStatus('Import failed. Use a CarlZen backup JSON file.');
    }
  }, []);

  const handleInstallApp = useCallback(async () => {
    if (!installPromptEvent) {
      setSyncStatus('Install is not currently available in this browser.');
      return;
    }

    await installPromptEvent.prompt();
    const result = await installPromptEvent.userChoice;
    if (result.outcome === 'accepted') {
      setSyncStatus('Install prompt accepted.');
      setInstallPromptEvent(null);
    } else {
      setSyncStatus('Install prompt dismissed.');
    }
  }, [installPromptEvent]);

  const closeSettingsSheet = useCallback(() => {
    localStorage.setItem(WELCOME_DISMISSED_KEY, 'true');
    setIsSettingsOpen(false);
  }, []);

  const executeMove = useCallback(
    (from: string, to: string, promotion: 'q' | 'r' | 'b' | 'n' = 'q') => {
      const currentFen = gameFenRef.current;
      const gameCopy = new Chess(currentFen);

      try {
        const move = gameCopy.move({ from, to, promotion });
        if (!move) {
          return false;
        }

        updateActiveSession((session) => ({
          ...session,
          fen: gameCopy.fen(),
          undoStack: [...session.undoStack, { fen: currentFen, san: move.san }],
          redoStack: [],
          lastMove: { from: move.from, to: move.to },
        }));
        setSelectedSquare(null);
        setPendingPromotion(null);
        return true;
      } catch {
        setSelectedSquare(null);
        setPendingPromotion(null);
        return false;
      }
    },
    [updateActiveSession]
  );

  const makeMoveUCI = useCallback(
    (uciMove: string) => {
      if (!uciMove || uciMove.length < 4) {
        return;
      }
      const from = uciMove.slice(0, 2);
      const to = uciMove.slice(2, 4);
      const promo = (uciMove[4] || 'q') as 'q' | 'r' | 'b' | 'n';
      executeMove(from, to, promo);
    },
    [executeMove]
  );

  const makeBestMove = useCallback(() => {
    if (!bestMoveUCI) {
      return;
    }
    makeMoveUCI(bestMoveUCI);
  }, [bestMoveUCI, makeMoveUCI]);

  const onDrop = useCallback(
    ({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) => {
      if (!targetSquare) {
        return false;
      }

      const currentFen = gameFenRef.current;
      const gameCopy = new Chess(currentFen);

      try {
        const legalMoves = gameCopy.moves({ square: sourceSquare as Square, verbose: true });
        const move = legalMoves.find((m) => m.to === targetSquare);
        if (!move) {
          return false;
        }

        if (move.promotion) {
          setPendingPromotion({ from: sourceSquare, to: targetSquare });
          return false;
        }

        return executeMove(sourceSquare, targetSquare);
      } catch {
        return false;
      }
    },
    [executeMove]
  );

  const onSquareClick = useCallback(
    ({ square }: { piece: unknown; square: string }) => {
      if (pendingPromotion) {
        return;
      }

      if (!selectedSquare) {
        const piece = game.get(square as Square);
        if (piece && piece.color === game.turn()) {
          setSelectedSquare(square);
        }
        return;
      }

      if (selectedSquare === square) {
        setSelectedSquare(null);
        return;
      }

      const pieceOnTarget = game.get(square as Square);
      if (pieceOnTarget && pieceOnTarget.color === game.turn()) {
        setSelectedSquare(square);
        return;
      }

      try {
        const legalMoves = game.moves({ square: selectedSquare as Square, verbose: true });
        const move = legalMoves.find((m) => m.to === square);
        if (!move) {
          setSelectedSquare(null);
          return;
        }

        if (move.promotion) {
          setPendingPromotion({ from: selectedSquare, to: square });
        } else {
          executeMove(selectedSquare, square);
        }
      } catch {
        setSelectedSquare(null);
      }
    },
    [executeMove, game, pendingPromotion, selectedSquare]
  );

  const legalMovesForSelected = useMemo(() => {
    if (!selectedSquare) {
      return [];
    }
    try {
      return game.moves({ square: selectedSquare as Square, verbose: true });
    } catch {
      return [];
    }
  }, [game, selectedSquare]);

  const fullMoveHistory = useMemo(() => {
    return [...undoStack, ...redoStack].map((entry) => entry.san);
  }, [undoStack, redoStack]);

  const activeMoveIndex = undoStack.length - 1;

  const fullMoveReviews = useMemo(() => {
    return [...undoStack, ...redoStack].map((entry) => entry.review);
  }, [undoStack, redoStack]);

  const handleSelectMove = useCallback(
    (targetIndex: number) => {
      setSelectedSquare(null);
      setPendingPromotion(null);

      updateActiveSession((session) => {
        const allEntries = [...session.undoStack, ...session.redoStack];
        if (allEntries.length === 0) {
          return session;
        }

        const startFen = session.undoStack[0]?.fen ?? session.fen;
        const tempGame = new Chess(startFen);

        const target = Math.max(-1, Math.min(targetIndex, allEntries.length - 1));
        const newUndoStack: HistEntry[] = [];
        let lastMoveObj: { from: string; to: string } | null = null;

        for (let i = 0; i <= target; i++) {
          const entry = allEntries[i];
          const beforeFen = tempGame.fen();
          try {
            const played = tempGame.move(entry.san);
            newUndoStack.push({ fen: beforeFen, san: played.san, review: entry.review });
            if (i === target) {
              lastMoveObj = { from: played.from, to: played.to };
            }
          } catch {
            break;
          }
        }

        const newRedoStack: HistEntry[] = allEntries.slice(newUndoStack.length);

        return {
          ...session,
          fen: tempGame.fen(),
          undoStack: newUndoStack,
          redoStack: newRedoStack,
          lastMove: lastMoveObj,
        };
      });
    },
    [updateActiveSession]
  );

  const engineLines: EngineLineDisplay[] = useMemo(() => {
    if (game.isGameOver() || multiPvs.length === 0) {
      return [];
    }

    return multiPvs.map((line) => {
      let evalStr = '';
      if (line.mate !== undefined) {
        const color = line.mate > 0 ? 'M' : '-M';
        evalStr = `${color}${Math.abs(line.mate)}`;
      } else if (line.cp !== undefined) {
        const val = (line.cp / 100).toFixed(2);
        evalStr = line.cp > 0 ? `+${val}` : val;
      }

      const sanMoves = uciLineToSan(game.fen(), line.pv.slice(0, 5));
      const uciMove = line.pv[0] || '';

      return {
        rank: line.multipv,
        evalStr,
        sanMoves,
        uciMove,
      };
    });
  }, [game, multiPvs]);

  const lastEntry = undoStack.at(-1);
  const lastVerdict = lastEntry?.review
    ? { text: describeReview(lastEntry.san, lastEntry.review), grade: lastEntry.review.grade }
    : null;

  useEffect(() => {
    moveHistoryRef.current = fullMoveHistory;
  }, [fullMoveHistory]);

  const gameStatus = useMemo(() => {
    if (game.isCheckmate()) {
      return 'checkmate';
    }
    if (game.isStalemate()) {
      return 'stalemate';
    }
    if (game.isDraw()) {
      return 'draw';
    }
    if (game.isCheck()) {
      return 'check';
    }
    return '';
  }, [game]);

  const analysisProgress = useMemo(() => {
    if (analysisStage === 'idle') {
      return 100;
    }

    const targetDepth = Math.max(1, analysisTargetDepthRef.current);
    const previewDepth = Math.max(1, analysisPreviewDepthRef.current);
    const currentDepth = Math.max(0, analysisDepth);

    if (analysisStage === 'preview' && targetDepth > previewDepth) {
      return Math.min(45, Math.round((currentDepth / previewDepth) * 45));
    }

    if (analysisStage === 'full' && targetDepth > previewDepth) {
      return Math.min(100, 45 + Math.round((currentDepth / targetDepth) * 55));
    }

    return Math.min(100, Math.round((currentDepth / targetDepth) * 100));
  }, [analysisDepth, analysisStage]);

  const analysisProgressLabel = useMemo(() => {
    if (analysisStage === 'idle') {
      return '';
    }

    const targetDepth = Math.max(1, analysisTargetDepthRef.current);
    const previewDepth = Math.max(1, analysisPreviewDepthRef.current);
    const currentDepth = Math.max(0, analysisDepth);

    if (analysisStage === 'preview' && targetDepth > previewDepth) {
      return `Preview ${Math.min(currentDepth, previewDepth)}/${previewDepth}`;
    }

    if (analysisStage === 'full' && targetDepth > previewDepth) {
      return `Refining ${Math.min(currentDepth, targetDepth)}/${targetDepth}`;
    }

    return `Analyzing ${Math.min(currentDepth, targetDepth)}/${targetDepth}`;
  }, [analysisDepth, analysisStage]);

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (lastMove) {
      styles[lastMove.from] = { backgroundColor: 'rgba(255, 255, 100, 0.35)' };
      styles[lastMove.to] = { backgroundColor: 'rgba(255, 255, 100, 0.55)' };
    }

    if (selectedSquare) {
      styles[selectedSquare] = {
        backgroundColor: 'rgba(91, 141, 239, 0.45)',
        boxShadow: 'inset 0 0 0 3px #5b8def',
      };

      for (const m of legalMovesForSelected) {
        const isCapture = Boolean(m.captured || m.san.includes('x'));
        if (isCapture) {
          styles[m.to] = {
            background: 'radial-gradient(circle, transparent 55%, rgba(239, 68, 68, 0.6) 56%)',
            borderRadius: '50%',
          };
        } else {
          styles[m.to] = {
            background: 'radial-gradient(circle, rgba(91, 141, 239, 0.65) 25%, transparent 26%)',
            borderRadius: '50%',
          };
        }
      }
    }

    if (game.isCheck()) {
      const board = game.board();
      const turn = game.turn();
      for (const row of board) {
        for (const square of row) {
          if (square && square.type === 'k' && square.color === turn) {
            styles[square.square] = { backgroundColor: 'rgba(255, 60, 60, 0.65)' };
          }
        }
      }
    }

    return styles;
  }, [lastMove, selectedSquare, legalMovesForSelected, game]);

  const arrows = useMemo(() => {
    if (game.isGameOver()) {
      return [];
    }

    const list: Array<{ startSquare: string; endSquare: string; color: string }> = [];

    if (multiPvs.length === 0 && bestMoveUCI && bestMoveUCI.length >= 4) {
      list.push({
        startSquare: bestMoveUCI.slice(0, 2),
        endSquare: bestMoveUCI.slice(2, 4),
        color: '#33cc33',
      });
      return list;
    }

    for (const line of multiPvs) {
      if (!line.pv || line.pv.length === 0) {
        continue;
      }

      const firstMove = line.pv[0];
      if (line.multipv === 1) {
        list.push({
          startSquare: firstMove.slice(0, 2),
          endSquare: firstMove.slice(2, 4),
          color: '#33cc33',
        });

        if (line.pv.length > 1) {
          const secondMove = line.pv[1];
          list.push({
            startSquare: secondMove.slice(0, 2),
            endSquare: secondMove.slice(2, 4),
            color: '#ff3333',
          });
        }
      } else {
        list.push({
          startSquare: firstMove.slice(0, 2),
          endSquare: firstMove.slice(2, 4),
          color: '#3399ff',
        });
      }
    }

    // lines left over from the previous position can briefly repeat a move; one arrow per move
    const seen = new Set<string>();
    return list.filter((arrow) => {
      const key = `${arrow.startSquare}${arrow.endSquare}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }, [bestMoveUCI, game, multiPvs]);

  const memoizedChessboard = useMemo(
    () => (
      <Chessboard
        options={{
          id: `board-${activeSessionId}`,
          position: game.fen(),
          boardOrientation,
          onPieceDrop: onDrop,
          onSquareClick,
          darkSquareStyle: { backgroundColor: 'var(--board-dark)' },
          lightSquareStyle: { backgroundColor: 'var(--board-light)' },
          dropSquareStyle: { boxShadow: 'inset 0 0 1px 6px rgba(255,255,255,0.75)' },
          animationDurationInMs: 300,
          squareStyles,
          arrows,
          allowDrawingArrows: true,
        }}
      />
    ),
    [activeSessionId, arrows, boardOrientation, game, onDrop, onSquareClick, squareStyles]
  );

  return (
    <div className="app-container">
      <SettingsSheet
        isOpen={isSettingsOpen}
        onClose={closeSettingsSheet}
        syncToken={syncToken}
        setSyncToken={setSyncToken}
        onSyncNow={() => {
          void syncNow();
        }}
        syncStatus={syncStatus}
        isSyncing={isSyncing}
        isOnline={isOnline}
        onExportSessions={handleExportSessions}
        onImportSessions={(file) => {
          void handleImportSessions(file);
        }}
        canInstall={Boolean(installPromptEvent)}
        onInstallApp={() => {
          void handleInstallApp();
        }}
      />
      <Sidebar
        fenInput={fenInput}
        setFenInput={setFenInput}
        onReset={handleReset}
        onOpenSettings={() => setIsSettingsOpen(true)}
        fenError={fenError}
        moveHistory={fullMoveHistory}
        activeMoveIndex={activeMoveIndex}
        onSelectMove={handleSelectMove}
        engineDepth={engineDepth}
        setEngineDepth={setEngineDepth}
        engineElo={engineElo}
        setEngineElo={setEngineElo}
        eloRange={eloRange}
        aiCoachEnabled={aiCoachEnabled}
        setAiCoachEnabled={setAiCoachEnabled}
        liveSlot={<LivePanel controller={liveController} live={liveState} verdict={lastVerdict} />}
        moveReviews={fullMoveReviews}
        coachProps={{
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
          isAiSummaryEnabled: aiCoachEnabled,
          engineLines,
          onPlayMoveUCI: makeMoveUCI,
        }}
      />

      <div className="main-board">
        <SessionTabs
          sessions={sessions}
          activeId={activeSessionId}
          onSelect={setActiveSessionId}
          onAdd={handleAddTab}
          onClose={handleCloseTab}
          onRename={handleRenameTab}
        />

        <BoardControls
          bestMoveSAN={bestMoveSAN}
          evaluation={evaluation}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onFlip={handleFlip}
        />
        <div className="board-wrapper">
          <div className="board-with-eval">
            <div
              className="vertical-eval-bar"
              style={{ flexDirection: boardOrientation === 'black' ? 'column' : 'column-reverse' }}
            >
              <div className="vertical-eval-fill" style={{ height: `${evalPercent}%` }} />
            </div>
            {memoizedChessboard}
          </div>
          {pendingPromotion && (
            <PromotionModal
              color={game.turn()}
              onSelect={(piece) => executeMove(pendingPromotion.from, pendingPromotion.to, piece)}
              onCancel={() => {
                setPendingPromotion(null);
                setSelectedSquare(null);
              }}
            />
          )}
        </div>
        <div className="fen-display-row">
          <input
            type="text"
            id="fen-readonly-display"
            name="currentFen"
            aria-label="Current board FEN notation"
            readOnly
            value={game.fen()}
            className="premium-input fen-readonly"
          />
          <div className="fen-actions">
            <button className="btn-secondary copy-btn" onClick={handleCopyFen}>
              <FaCopy /> {copied ? 'Copied!' : 'Copy FEN'}
            </button>
            <button className="btn-secondary copy-btn" onClick={handleCopyPgn}>
              <FaCopy /> {copiedPgn ? 'Copied!' : 'Copy PGN'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
