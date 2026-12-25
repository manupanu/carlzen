import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess } from 'chess.js';
import {
  FaBolt,
  FaBookOpen,
  FaChevronLeft,
  FaChevronRight,
  FaCopy,
  FaPlay,
  FaTimes,
} from 'react-icons/fa';
import { Sidebar, type SidebarTab } from './Sidebar';
import { BoardControls, type PlayMode } from './BoardControls';
import { CapturedPieces } from './CapturedPieces';
import { getMaterialBalance } from './material';
import { getOpeningContinuations, identifyOpening } from './openings';
import { analyzeFullGame } from './gameReviewer';
import { SettingsSheet } from './SettingsSheet';
import { ShortcutsModal } from './ShortcutsModal';
import { SessionTabs, type HistEntry } from './SessionTabs';
import { applyLivePosition } from './live/applyPosition';
import {
  describeReview,
  grade,
  movePlayed,
  winShareLost,
  type Grade,
  type WhiteScore,
} from './live/review';
import type { LivePosition } from './live/controller';
import { LivePanel } from './live/LivePanel';
import { useLiveController } from './live/useLiveController';
import { PromotionModal } from './PromotionModal';
import {
  applyUciLineToFen,
  createSession,
  exportAnnotatedPgn,
  isValidFen,
  parsePgnGames,
  START_FEN,
  uciToSan,
  type ParsedPgnGame,
} from './sessions';
import { useGameSessionSync } from './useGameSessionSync';
import { useCoach } from './useCoach';
import { useEngineAnalysis } from './useEngineAnalysis';
import { useBoardInteractions, type MovePlayedInfo } from './useBoardInteractions';
import { analyzePositionInsights, type PhaseAccuracySummary } from './chessInsights';
import {
  DRILLS_STORAGE_KEY,
  getDueDrills,
  loadDrills,
  mergeDrills,
  recordDrillAttempt,
  saveDrills,
  STARTER_DRILLS,
  type DrillItem,
} from './drills';
import { playChessSound } from './sounds';
import type { BoardTheme, CoachPreferences } from './sync';
import type { DrillAttemptStatus, DrillSourceTab } from './DrillPanel';
import './App.css';

const PREFERENCES_STORAGE_KEY = 'carlzen_preferences';

const DEFAULT_PREFERENCES: CoachPreferences = {
  coachLevel: 'club',
  coachStyle: 'direct',
  boardTheme: 'sage',
  soundEnabled: true,
  showThreat: false,
};

const BOARD_THEME_COLORS: Record<BoardTheme, { light: string; dark: string }> = {
  sage: { light: '#ebecd0', dark: '#779556' },
  walnut: { light: '#f0d9b5', dark: '#b58863' },
  slate: { light: '#dee3e6', dark: '#8ca2ad' },
  ocean: { light: '#d8e6ef', dark: '#5280a0' },
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface SessionReviewData {
  movesKey: string;
  scores: WhiteScore[];
  phaseSummary: PhaseAccuracySummary | null;
  estimatedElo: number | null;
  keyMoments: number[];
  drills: DrillItem[];
}

interface PvPreviewState {
  baseFen: string;
  lineIndex: number;
  pvUci: string[];
  plyIndex: number;
}

interface ActiveDrillSession {
  queue: DrillItem[];
  index: number;
  source: DrillSourceTab;
  status: DrillAttemptStatus;
  hintTier: 0 | 1 | 2 | 3;
  revealed: boolean;
  recordedAttempt: boolean;
}

function loadInitialPreferences(): CoachPreferences {
  try {
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<CoachPreferences>;
    const coachLevel =
      parsed.coachLevel === 'beginner' ||
      parsed.coachLevel === 'club' ||
      parsed.coachLevel === 'advanced'
        ? parsed.coachLevel
        : DEFAULT_PREFERENCES.coachLevel;
    const coachStyle =
      parsed.coachStyle === 'direct' ||
      parsed.coachStyle === 'socratic' ||
      parsed.coachStyle === 'encouraging'
        ? parsed.coachStyle
        : DEFAULT_PREFERENCES.coachStyle;
    const boardTheme =
      parsed.boardTheme === 'sage' ||
      parsed.boardTheme === 'walnut' ||
      parsed.boardTheme === 'slate' ||
      parsed.boardTheme === 'ocean'
        ? parsed.boardTheme
        : DEFAULT_PREFERENCES.boardTheme;
    return {
      coachLevel,
      coachStyle,
      boardTheme,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_PREFERENCES.soundEnabled,
      showThreat:
        typeof parsed.showThreat === 'boolean'
          ? parsed.showThreat
          : DEFAULT_PREFERENCES.showThreat,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function loadInitialDrills(): DrillItem[] {
  const raw = localStorage.getItem(DRILLS_STORAGE_KEY);
  if (raw === null) {
    return [...STARTER_DRILLS];
  }
  const loaded = loadDrills();
  if (loaded.length === 0 && raw.trim() !== '[]') {
    return [...STARTER_DRILLS];
  }
  return loaded;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

function formatEvalBarPill(
  engineScore: { cp?: number; mate?: number } | null,
  isCheckmate: boolean,
  isDraw: boolean
): string {
  if (engineScore?.mate !== undefined) {
    return `M${Math.abs(engineScore.mate)}`;
  }
  if (engineScore?.cp !== undefined) {
    const val = engineScore.cp / 100;
    if (Math.abs(val) < 0.05) return '0.0';
    return val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1);
  }
  if (isCheckmate) return '#';
  if (isDraw) return '½';
  return '';
}

function getSquareCornerPosition(
  square: string,
  orientation: 'white' | 'black'
): { left: string; top: string } | null {
  if (!/^[a-h][1-8]$/.test(square)) return null;
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 7 - rank : rank;
  return {
    left: `${(col + 1) * 12.5}%`,
    top: `${row * 12.5}%`,
  };
}

function getBadgeGlyph(moveGrade: Grade): string | null {
  switch (moveGrade) {
    case 'brilliant':
      return '!!';
    case 'great':
      return '!';
    case 'best':
      return '★';
    case 'good':
      return '✓';
    case 'inaccuracy':
      return '?!';
    case 'mistake':
      return '?';
    case 'blunder':
      return '??';
    case 'missed_win':
      return '✕';
    case 'book':
      return null; // rendered as book icon
  }
}

function App() {
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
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

  // Persisted preferences (coach persona, board theme, sound, threat)
  const [preferences, setPreferences] = useState<CoachPreferences>(loadInitialPreferences);
  useEffect(() => {
    try {
      localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore storage quota errors
    }
  }, [preferences]);

  const soundEnabledRef = useRef(preferences.soundEnabled);
  useEffect(() => {
    soundEnabledRef.current = preferences.soundEnabled;
  }, [preferences.soundEnabled]);

  // Persistent spaced-repetition Mistake Deck
  const [drillDeck, setDrillDeck] = useState<DrillItem[]>(loadInitialDrills);
  const [drillClock, setDrillClock] = useState(() => Date.now());
  useEffect(() => {
    saveDrills(drillDeck);
  }, [drillDeck]);

  const handleMergeRemoteDrills = useCallback((remoteDrills: DrillItem[]) => {
    setDrillDeck((prev) => mergeDrills(prev, remoteDrills));
    setDrillClock(Date.now());
  }, []);

  const handleApplyRemotePreferences = useCallback((remotePrefs: CoachPreferences) => {
    setPreferences(remotePrefs);
  }, []);

  // 1. Session & Sync management
  const {
    sessions,
    setSessions,
    activeSessionId,
    setActiveSessionId,
    syncToken,
    setSyncToken,
    syncStatus,
    setSyncStatus,
    isSyncing,
    updateActiveSession,
    syncNow,
    handleAddTab,
    loadParsedPgnGames,
    handleCloseTab,
    handleRenameTab,
    handleExportSessions,
    handleImportSessions,
  } = useGameSessionSync(isOnline, {
    drills: drillDeck,
    onMergeRemoteDrills: handleMergeRemoteDrills,
    preferences,
    onApplyRemotePreferences: handleApplyRemotePreferences,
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

  // Sidebar & modal UI state (SettingsSheet NEVER auto-opens on first launch)
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('coach');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [fenInput, setFenInput] = useState('');
  const [fenError, setFenError] = useState('');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedPgn, setCopiedPgn] = useState(false);
  const [savedMistakesFeedback, setSavedMistakesFeedback] = useState<string | null>(null);
  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  // Play vs Computer, Game Review, PV Preview, Concept Highlight & Drill state
  const [playMode, setPlayMode] = useState<PlayMode>('analysis');
  const [isAnalyzingGame, setIsAnalyzingGame] = useState(false);
  const [analyzingSessionId, setAnalyzingSessionId] = useState<string | null>(null);
  const [reviewProgress, setReviewProgress] = useState<{ current: number; total: number } | null>(null);
  const [reviewDataBySession, setReviewDataBySession] = useState<Record<string, SessionReviewData>>({});
  const [pvPreview, setPvPreview] = useState<PvPreviewState | null>(null);
  const [conceptHighlightState, setConceptHighlightState] = useState<{ fen: string; squares: string[] }>({
    fen: activeSession.fen,
    squares: [],
  });
  const [playHintState, setPlayHintState] = useState<{ fen: string; tier: 0 | 1 | 2 | 3 }>({
    fen: activeSession.fen,
    tier: 0,
  });
  const [drillSession, setDrillSession] = useState<ActiveDrillSession | null>(null);
  const [drillSourceTab, setDrillSourceTab] = useState<DrillSourceTab>('deck');

  const gameReviewAbortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const copyPgnTimerRef = useRef<number | undefined>(undefined);
  const feedbackTimerRef = useRef<number | undefined>(undefined);
  const importFeedbackTimerRef = useRef<number | undefined>(undefined);
  const pendingDrillExplainRef = useRef<DrillItem | null>(null);
  const coachActionsRef = useRef<{
    request: (fen: string, move: string, moveUci?: string) => void;
    abort: () => void;
  }>({
    request: () => {},
    abort: () => {},
  });

  useEffect(() => {
    return () => {
      gameReviewAbortRef.current?.abort();
      window.clearTimeout(copyTimerRef.current);
      window.clearTimeout(copyPgnTimerRef.current);
      window.clearTimeout(feedbackTimerRef.current);
      window.clearTimeout(importFeedbackTimerRef.current);
    };
  }, []);

  // 2. Live mode screen controller
  const handleLivePosition = useCallback(
    (position: LivePosition) => {
      setPvPreview(null);
      updateActiveSession((session) =>
        applyLivePosition(session, position.fen, position.flipped ? 'black' : 'white')
      );
    },
    [updateActiveSession]
  );
  const { controller: liveController, state: liveState } = useLiveController(handleLivePosition);

  // 3. Move analysis recording and grading
  const analysedRef = useRef(new Map<string, { score: WhiteScore; bestUci?: string }>());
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

  // Derived session & review data
  const currentFen = game.fen();
  const playedMoveHistory = useMemo(() => undoStack.map((entry) => entry.san), [undoStack]);
  const fullMoveHistory = useMemo(
    () => [...undoStack, ...redoStack].map((entry) => entry.san),
    [undoStack, redoStack]
  );
  const currentStartFen = useMemo(
    () => (undoStack.length > 0 ? undoStack[0].fen : currentFen),
    [undoStack, currentFen]
  );
  const currentMovesKey = useMemo(
    () => `${currentStartFen}|${fullMoveHistory.join(' ')}`,
    [currentStartFen, fullMoveHistory]
  );

  const activeSessionReview = useMemo(() => {
    const entry = reviewDataBySession[activeSession.id];
    return entry && entry.movesKey === currentMovesKey ? entry : null;
  }, [reviewDataBySession, activeSession.id, currentMovesKey]);

  const evalScores = useMemo(() => activeSessionReview?.scores ?? [], [activeSessionReview]);
  const gameDrills = useMemo(() => activeSessionReview?.drills ?? [], [activeSessionReview]);
  const keyMoments = useMemo(() => activeSessionReview?.keyMoments ?? [], [activeSessionReview]);

  const activeMoveIndex = undoStack.length - 1;
  const fullMoveReviews = useMemo(
    () => [...undoStack, ...redoStack].map((entry) => entry.review),
    [undoStack, redoStack]
  );

  const currentOpening = useMemo(
    () => identifyOpening(playedMoveHistory, currentFen),
    [playedMoveHistory, currentFen]
  );

  const lastEntry = undoStack.at(-1);
  const lastVerdict = useMemo(
    () =>
      lastEntry?.review
        ? { text: describeReview(lastEntry.san, lastEntry.review), grade: lastEntry.review.grade }
        : null,
    [lastEntry]
  );

  // Active drill resolution
  const activeDrill = drillSession ? drillSession.queue[drillSession.index] ?? null : null;
  const isDrillActive = Boolean(activeDrill);
  const hideEngineSpoilers = isDrillActive || playMode !== 'analysis';

  const activeDrillBoardData = useMemo(() => {
    if (!activeDrill) return null;
    if (drillSession?.status === 'solved') {
      const applied = applyUciLineToFen(activeDrill.fen, [activeDrill.bestUci], 1);
      if (applied) {
        return { fen: applied.fen, lastMove: applied.lastMove ?? null };
      }
    }
    return { fen: activeDrill.fen, lastMove: null };
  }, [activeDrill, drillSession?.status]);

  // Active PV preview (auto-invalidates if session FEN changed or drill/play mode active)
  const activePvPreview = useMemo(() => {
    if (!pvPreview || isDrillActive || playMode !== 'analysis') return null;
    if (pvPreview.baseFen !== currentFen) return null;
    return pvPreview;
  }, [pvPreview, isDrillActive, playMode, currentFen]);

  const previewData = useMemo(() => {
    if (!activePvPreview) return null;
    return applyUciLineToFen(
      activePvPreview.baseFen,
      activePvPreview.pvUci,
      activePvPreview.plyIndex + 1
    );
  }, [activePvPreview]);

  const isComputerTurn = useMemo(() => {
    if (isDrillActive || game.isGameOver()) return false;
    if (playMode === 'play-white') return game.turn() === 'b';
    if (playMode === 'play-black') return game.turn() === 'w';
    return false;
  }, [isDrillActive, game, playMode]);

  // 4. Engine analysis hook
  const engineProps = useEngineAnalysis({
    fen: currentFen,
    isGameOver: isDrillActive || game.isGameOver(),
    isCheckmate: !isDrillActive && game.isCheckmate(),
    isStalemate: !isDrillActive && game.isStalemate(),
    turn: game.turn(),
    showThreat: preferences.showThreat && !hideEngineSpoilers,
    onRecordAnalysis: recordAnalysis,
    onRequestCoaching: (f, move, uci) => {
      if (!hideEngineSpoilers) {
        coachActionsRef.current.request(f, move, uci);
      }
    },
    onStopCoaching: () => coachActionsRef.current.abort(),
  });

  const {
    isEngineReady,
    bestMoveUCI,
    bestMoveSAN,
    evaluation,
    evalPercent,
    engineScore,
    engineDepth,
    setEngineDepth,
    engineElo,
    setEngineElo,
    eloRange,
    multiPvs,
    isAnalyzing,
    analysisStatus,
    analysisDepth,
    analysisStage,
    analysisFen,
    engineLines,
    threatUci,
    threatSan,
  } = engineProps;

  // Enrich engineLines with full pvUci for interactive PV preview
  const enrichedEngineLines = useMemo(() => {
    return engineLines.map((line) => {
      const matched = multiPvs.find((pv) => pv.multipv === line.rank);
      return matched ? { ...line, pvUci: matched.pv.slice(0, 5) } : line;
    });
  }, [engineLines, multiPvs]);

  // Grounded Chess Insights & Opening Book Continuations
  const positionInsights = useMemo(() => {
    if (hideEngineSpoilers || game.isGameOver()) return null;
    try {
      return analyzePositionInsights(currentFen, bestMoveUCI || undefined, multiPvs[0]?.pv);
    } catch {
      return null;
    }
  }, [hideEngineSpoilers, game, currentFen, bestMoveUCI, multiPvs]);

  const bookContinuations = useMemo(() => {
    if (hideEngineSpoilers || currentStartFen !== START_FEN || game.isGameOver()) return [];
    return getOpeningContinuations(playedMoveHistory).slice(0, 4);
  }, [hideEngineSpoilers, currentStartFen, game, playedMoveHistory]);

  // 5. AI Coach feedback hook
  const coach = useCoach({
    fen: currentFen,
    engineDepth,
    engineScore,
    evaluation,
    multiPvs,
    moveHistory: playedMoveHistory,
    isSharingScreen: liveState.sharing,
    isOnline,
    coachLevel: preferences.coachLevel,
    coachStyle: preferences.coachStyle,
    opening: currentOpening,
    insights: positionInsights,
    threatSan: !hideEngineSpoilers ? threatSan : null,
    playedMove: lastEntry?.san ?? null,
    playedReview: lastEntry?.review ?? null,
  });

  useEffect(() => {
    coachActionsRef.current = {
      request: coach.requestCoachingAdvice,
      abort: coach.abortCoaching,
    };
  }, [coach.requestCoachingAdvice, coach.abortCoaching]);

  const {
    aiCoachEnabled,
    setAiCoachEnabled,
    coachAdvice,
    coachMessages,
    isCoaching,
    fetchCoachingAdvice,
    clearConversation,
    askFollowUp,
    requestHint,
  } = coach;

  // Trigger deferred Ask Coach Why after switching board to a drill's FEN
  useEffect(() => {
    const pending = pendingDrillExplainRef.current;
    if (!pending) return;
    if (currentFen.split(' ').slice(0, 4).join(' ') !== pending.fen.split(' ').slice(0, 4).join(' ')) {
      return;
    }
    pendingDrillExplainRef.current = null;
    const timer = window.setTimeout(() => {
      void fetchCoachingAdvice(currentFen, pending.bestSan, pending.bestUci);
    }, 30);
    return () => window.clearTimeout(timer);
  }, [currentFen, fetchCoachingAdvice]);

  // Derived board display state (Drill > PV Preview > Live Session)
  const displayedFen = activeDrillBoardData?.fen ?? previewData?.fen ?? currentFen;
  const displayedGame = useMemo(() => new Chess(displayedFen), [displayedFen]);
  const displayedLastMove = activeDrillBoardData
    ? activeDrillBoardData.lastMove
    : previewData
    ? previewData.lastMove ?? null
    : lastMove;
  const displayedOrientation: 'white' | 'black' = activeDrill
    ? activeDrill.fen.split(' ')[1] === 'b'
      ? 'black'
      : 'white'
    : boardOrientation;

  const materialBalance = useMemo(() => getMaterialBalance(displayedFen), [displayedFen]);

  // Effective hint tier & board highlights
  const playHintTier: 0 | 1 | 2 | 3 =
    playMode !== 'analysis' && !isDrillActive && playHintState.fen === currentFen
      ? playHintState.tier
      : 0;

  const activeHighlightedSquares = useMemo(() => {
    if (isDrillActive && activeDrill) {
      if ((drillSession?.hintTier ?? 0) >= 2 && drillSession?.status !== 'solved') {
        return [activeDrill.bestUci.slice(0, 2)];
      }
      return [];
    }
    if (playMode !== 'analysis') {
      if (playHintTier >= 2 && bestMoveUCI && bestMoveUCI.length >= 4) {
        return [bestMoveUCI.slice(0, 2)];
      }
      return [];
    }
    if (previewData) return [];
    return conceptHighlightState.fen === currentFen ? conceptHighlightState.squares : [];
  }, [
    isDrillActive,
    activeDrill,
    drillSession?.hintTier,
    drillSession?.status,
    playMode,
    playHintTier,
    bestMoveUCI,
    previewData,
    conceptHighlightState,
    currentFen,
  ]);

  const activeHintArrowUci = useMemo(() => {
    if (isDrillActive && activeDrill) {
      if ((drillSession?.hintTier === 3 || drillSession?.revealed) && drillSession?.status !== 'solved') {
        return activeDrill.bestUci;
      }
      return null;
    }
    if (playMode !== 'analysis' && playHintTier >= 3 && bestMoveUCI && bestMoveUCI.length >= 4) {
      return bestMoveUCI;
    }
    return null;
  }, [isDrillActive, activeDrill, drillSession?.hintTier, drillSession?.revealed, drillSession?.status, playMode, playHintTier, bestMoveUCI]);

  // Move played sound & preview cleanup
  const handleMovePlayed = useCallback((info: MovePlayedInfo) => {
    setPvPreview(null);
    const enabled = soundEnabledRef.current;
    if (info.isGameOver) {
      playChessSound('gameEnd', enabled);
    } else if (info.isCheck) {
      playChessSound('check', enabled);
    } else if (info.isPromotion) {
      playChessSound('promote', enabled);
    } else if (info.isCastle) {
      playChessSound('castle', enabled);
    } else if (info.captured) {
      playChessSound('capture', enabled);
    } else {
      playChessSound('move', enabled);
    }
  }, []);

  // Drill move interceptor (runs without mutating active game session)
  const handleInterceptMove = useCallback(
    (uci: string): boolean => {
      if (previewData) {
        setPvPreview(null);
        return true;
      }
      if (!drillSession) {
        return false;
      }
      const drill = drillSession.queue[drillSession.index];
      if (!drill) return false;
      if (drillSession.status === 'solved') {
        return true;
      }

      const normalizedPlayed = uci.toLowerCase();
      const normalizedBest = drill.bestUci.toLowerCase();
      let isCorrect = normalizedPlayed === normalizedBest;

      // Also accept an alternate immediate checkmate as correct
      if (!isCorrect) {
        try {
          const checkGame = new Chess(drill.fen);
          checkGame.move({
            from: normalizedPlayed.slice(0, 2),
            to: normalizedPlayed.slice(2, 4),
            promotion: normalizedPlayed[4] as 'q' | 'r' | 'b' | 'n' | undefined,
          });
          if (checkGame.isCheckmate()) {
            isCorrect = true;
          }
        } catch {
          // ignore
        }
      }

      const now = Date.now();
      if (isCorrect) {
        playChessSound('drillSuccess', soundEnabledRef.current);
        const solvedClean = !drillSession.recordedAttempt && !drillSession.revealed;
        setDrillSession((prev) =>
          prev
            ? {
                ...prev,
                status: 'solved',
                recordedAttempt: true,
              }
            : null
        );
        if (solvedClean) {
          setDrillDeck((prev) =>
            prev.map((item) => (item.id === drill.id ? recordDrillAttempt(item, true, now) : item))
          );
          setDrillClock(now);
        }
      } else {
        playChessSound('drillFail', soundEnabledRef.current);
        const shouldRecordLapse = !drillSession.recordedAttempt;
        setDrillSession((prev) =>
          prev
            ? {
                ...prev,
                status: 'failed',
                recordedAttempt: true,
              }
            : null
        );
        if (shouldRecordLapse) {
          setDrillDeck((prev) =>
            prev.map((item) => (item.id === drill.id ? recordDrillAttempt(item, false, now) : item))
          );
          setDrillClock(now);
        }
      }

      return true;
    },
    [drillSession, previewData]
  );

  // 6. Board interactions hook
  const {
    setSelectedSquare,
    pendingPromotion,
    setPendingPromotion,
    executeMove,
    makeMoveUCI,
    onDrop,
    onSquareClick,
    squareStyles,
    arrows,
  } = useBoardInteractions({
    game: displayedGame,
    lastMove: displayedLastMove,
    undoStack,
    bestMoveUCI,
    multiPvs,
    playMode: isDrillActive ? 'analysis' : playMode,
    isComputerTurn: isDrillActive || Boolean(previewData) ? false : isComputerTurn,
    updateActiveSession,
    hideEngineArrows: hideEngineSpoilers || Boolean(previewData),
    showThreat: preferences.showThreat,
    threatUci,
    highlightedSquares: activeHighlightedSquares,
    hintArrowUci: activeHintArrowUci,
    onMovePlayed: handleMovePlayed,
    interceptMove: isDrillActive || Boolean(previewData) ? handleInterceptMove : undefined,
  });

  // Computer reply move effect: wait for completed bestmove on the current position
  useEffect(() => {
    if (
      isDrillActive ||
      !isComputerTurn ||
      !bestMoveUCI ||
      isAnalyzing ||
      analysisStage !== 'idle' ||
      analysisFen !== currentFen ||
      isCoaching
    ) {
      return;
    }
    const timer = setTimeout(() => {
      makeMoveUCI(bestMoveUCI);
    }, 450);
    return () => clearTimeout(timer);
  }, [
    isDrillActive,
    isComputerTurn,
    bestMoveUCI,
    isAnalyzing,
    analysisStage,
    analysisFen,
    currentFen,
    makeMoveUCI,
    isCoaching,
  ]);

  const handleSetPlayMode = useCallback(
    (mode: PlayMode) => {
      setPvPreview(null);
      setDrillSession(null);
      if (mode !== 'analysis') {
        clearConversation();
      }
      setPlayMode(mode);
      if (mode === 'play-white') {
        updateActiveSession((session) => ({ ...session, orientation: 'white' }));
      } else if (mode === 'play-black') {
        updateActiveSession((session) => ({ ...session, orientation: 'black' }));
      }
    },
    [clearConversation, updateActiveSession]
  );

  const handleSelectSession = useCallback(
    (id: string) => {
      setPvPreview(null);
      setDrillSession(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setActiveSessionId(id);
    },
    [setActiveSessionId, setSelectedSquare, setPendingPromotion]
  );

  const handleAddSessionTab = useCallback(() => {
    setPvPreview(null);
    setDrillSession(null);
    setSelectedSquare(null);
    setPendingPromotion(null);
    handleAddTab();
  }, [handleAddTab, setSelectedSquare, setPendingPromotion]);

  const handleCloseSessionTab = useCallback(
    (id: string, e: React.MouseEvent) => {
      setPvPreview(null);
      setDrillSession(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      handleCloseTab(id, e);
    },
    [handleCloseTab, setSelectedSquare, setPendingPromotion]
  );

  const handlePlayEngineMoveUCI = useCallback(
    (uciMove: string) => {
      if (!uciMove || uciMove.length < 4 || isDrillActive) return;
      setPvPreview(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      const baseFen = currentFen;
      const gameCopy = new Chess(baseFen);
      const from = uciMove.slice(0, 2);
      const to = uciMove.slice(2, 4);
      const rawPromo = uciMove[4]?.toLowerCase();
      const promotion: 'q' | 'r' | 'b' | 'n' =
        rawPromo === 'r' || rawPromo === 'b' || rawPromo === 'n' ? rawPromo : 'q';
      try {
        const move = gameCopy.move({ from, to, promotion });
        if (!move) return;
        updateActiveSession((session) => {
          if (session.fen !== baseFen) return session;
          return {
            ...session,
            fen: gameCopy.fen(),
            undoStack: [...session.undoStack, { fen: baseFen, san: move.san }],
            redoStack: [],
            lastMove: { from: move.from, to: move.to },
          };
        });
        handleMovePlayed({
          san: move.san,
          uci: `${move.from}${move.to}${move.promotion ?? ''}`,
          captured: Boolean(move.captured),
          isCheck: gameCopy.isCheck(),
          isCastle: move.isKingsideCastle() || move.isQueensideCastle(),
          isPromotion: Boolean(move.promotion),
          isGameOver: gameCopy.isGameOver(),
        });
      } catch {
        // ignore invalid UCI
      }
    },
    [currentFen, isDrillActive, updateActiveSession, handleMovePlayed, setSelectedSquare, setPendingPromotion]
  );

  const makeBestMove = useCallback(() => {
    if (!bestMoveUCI || isDrillActive) return;
    handlePlayEngineMoveUCI(bestMoveUCI);
  }, [bestMoveUCI, isDrillActive, handlePlayEngineMoveUCI]);

  const handlePlayBookMove = useCallback(
    (san: string) => {
      if (isDrillActive || previewData) return;
      try {
        const temp = new Chess(currentFen);
        const played = temp.move(san);
        if (played) {
          executeMove(played.from, played.to, played.promotion as 'q' | 'r' | 'b' | 'n' | undefined);
        }
      } catch {
        // ignore invalid book move
      }
    },
    [currentFen, executeMove, isDrillActive, previewData]
  );

  // PV Preview handlers
  const handlePreviewVariation = useCallback(
    (pvUci: string[], plyIndex: number) => {
      if (pvUci.length === 0 || isDrillActive || playMode !== 'analysis') return;
      const lineIndex = enrichedEngineLines.findIndex(
        (line) => line.pvUci && line.pvUci[0] === pvUci[0] && line.pvUci.length === pvUci.length
      );
      setPvPreview({
        baseFen: currentFen,
        lineIndex: lineIndex >= 0 ? lineIndex : 0,
        pvUci,
        plyIndex: Math.max(0, Math.min(plyIndex, pvUci.length - 1)),
      });
      setSelectedSquare(null);
      setPendingPromotion(null);
    },
    [currentFen, enrichedEngineLines, isDrillActive, playMode, setPendingPromotion, setSelectedSquare]
  );

  const handleStepPreview = useCallback((delta: -1 | 1) => {
    setPvPreview((prev) => {
      if (!prev) return null;
      const nextPly = prev.plyIndex + delta;
      if (nextPly < 0 || nextPly >= prev.pvUci.length) return prev;
      return { ...prev, plyIndex: nextPly };
    });
  }, []);

  const handlePlayPreviewedLine = useCallback(() => {
    if (!activePvPreview) return;
    const movesToPlay = activePvPreview.pvUci.slice(0, activePvPreview.plyIndex + 1);
    setPvPreview(null);
    const temp = new Chess(activePvPreview.baseFen);
    const newEntries: HistEntry[] = [];
    let lastPlayed: { from: string; to: string } | null = null;
    for (const uci of movesToPlay) {
      const beforeFen = temp.fen();
      try {
        const played = temp.move(uci);
        newEntries.push({ fen: beforeFen, san: played.san });
        lastPlayed = { from: played.from, to: played.to };
      } catch {
        break;
      }
    }
    if (newEntries.length === 0) return;
    updateActiveSession((session) => {
      if (session.fen !== activePvPreview.baseFen) return session;
      return {
        ...session,
        fen: temp.fen(),
        undoStack: [...session.undoStack, ...newEntries],
        redoStack: [],
        lastMove: lastPlayed,
      };
    });
    playChessSound('move', soundEnabledRef.current);
  }, [activePvPreview, updateActiveSession]);

  // Full game review execution
  const handleAnalyzeGame = useCallback(async () => {
    if (fullMoveHistory.length === 0 || isAnalyzingGame) return;
    const controller = new AbortController();
    const targetSessionId = activeSession.id;
    const targetSessionName = activeSession.name;
    const targetOpeningName = currentOpening?.name;
    const targetMovesKey = currentMovesKey;
    const startFen = currentStartFen;
    const movesToAnalyze = [...fullMoveHistory];

    gameReviewAbortRef.current?.abort();
    gameReviewAbortRef.current = controller;
    setIsAnalyzingGame(true);
    setAnalyzingSessionId(targetSessionId);
    setReviewProgress({ current: 0, total: movesToAnalyze.length + 1 });

    try {
      const result = await analyzeFullGame(
        movesToAnalyze,
        startFen,
        10,
        (progress) => {
          if (gameReviewAbortRef.current === controller) {
            setReviewProgress(progress);
          }
        },
        controller.signal,
        {
          ...(targetOpeningName ? { openingName: targetOpeningName } : {}),
          sourceSessionName: targetSessionName,
        }
      );

      if (controller.signal.aborted) {
        return;
      }

      setReviewDataBySession((prev) => ({
        ...prev,
        [targetSessionId]: {
          movesKey: targetMovesKey,
          scores: result.positionEvals.map((e) => e.score),
          phaseSummary: result.phaseSummary,
          estimatedElo: result.estimatedElo.overall,
          keyMoments: result.keyMoments,
          drills: result.drills,
        },
      }));

      setSessions((prev) =>
        prev.map((session) => {
          if (session.id !== targetSessionId) return session;
          const sessionAllEntries = [...session.undoStack, ...session.redoStack];
          const sessionStartFen = session.undoStack.length > 0 ? session.undoStack[0].fen : session.fen;
          const sessionMovesKey = `${sessionStartFen}|${sessionAllEntries.map((e) => e.san).join(' ')}`;
          if (sessionMovesKey !== targetMovesKey) return session;

          const updated = sessionAllEntries.map((entry, idx) => ({
            ...entry,
            review: result.reviews[idx] ?? entry.review,
          }));
          return {
            ...session,
            undoStack: updated.slice(0, session.undoStack.length),
            redoStack: updated.slice(session.undoStack.length),
            updatedAt: Date.now(),
          };
        })
      );
    } catch (err: unknown) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        console.error('Game analysis failed:', err);
      }
    } finally {
      if (gameReviewAbortRef.current === controller) {
        gameReviewAbortRef.current = null;
        setIsAnalyzingGame(false);
        setAnalyzingSessionId(null);
        setReviewProgress(null);
      }
    }
  }, [
    fullMoveHistory,
    isAnalyzingGame,
    activeSession.id,
    activeSession.name,
    currentOpening?.name,
    currentMovesKey,
    currentStartFen,
    setSessions,
  ]);

  const handleCancelAnalysis = useCallback(() => {
    gameReviewAbortRef.current?.abort();
    gameReviewAbortRef.current = null;
    setIsAnalyzingGame(false);
    setAnalyzingSessionId(null);
    setReviewProgress(null);
  }, []);

  // Review This Game (from Play mode game-over banner)
  const handleReviewFinishedGame = useCallback(() => {
    setPlayMode('analysis');
    setDrillSession(null);
    setPvPreview(null);
    setSidebarTab('review');
    void handleAnalyzeGame();
  }, [handleAnalyzeGame]);

  // Board navigation actions
  const handleUndo = useCallback(() => {
    if (isDrillActive) return;
    setPvPreview(null);
    setSelectedSquare(null);
    setPendingPromotion(null);
    updateActiveSession((session) => {
      if (session.undoStack.length === 0) return session;
      const turnNow = session.fen.split(' ')[1];
      const computerToMove =
        (playMode === 'play-white' && turnNow === 'b') ||
        (playMode === 'play-black' && turnNow === 'w');
      const steps = playMode !== 'analysis' && !computerToMove && session.undoStack.length >= 2 ? 2 : 1;
      const remainingUndo = session.undoStack.slice(0, session.undoStack.length - steps);
      const removed = session.undoStack.slice(session.undoStack.length - steps);
      const targetFen = removed[0].fen;
      const redoEntries: HistEntry[] = removed.map((e, idx) => ({
        fen: idx + 1 < removed.length ? removed[idx + 1].fen : session.fen,
        san: e.san,
        ...(e.review ? { review: e.review } : {}),
      }));
      const prevEntry = remainingUndo.at(-1);
      const prevPlayed = prevEntry ? movePlayed(prevEntry.fen, targetFen) : null;
      return {
        ...session,
        fen: targetFen,
        undoStack: remainingUndo,
        redoStack: [...redoEntries, ...session.redoStack],
        lastMove: prevPlayed ? { from: prevPlayed.uci.slice(0, 2), to: prevPlayed.uci.slice(2, 4) } : null,
      };
    });
  }, [isDrillActive, playMode, setSelectedSquare, setPendingPromotion, updateActiveSession]);

  const handleRedo = useCallback(() => {
    if (isDrillActive) return;
    setPvPreview(null);
    setSelectedSquare(null);
    setPendingPromotion(null);
    updateActiveSession((session) => {
      if (session.redoStack.length === 0) return session;
      const entry = session.redoStack[0];
      let lastMoveObj: { from: string; to: string } | null = null;
      try {
        const played = new Chess(session.fen).move(entry.san);
        lastMoveObj = { from: played.from, to: played.to };
      } catch {
        lastMoveObj = null;
      }
      return {
        ...session,
        fen: entry.fen,
        undoStack: [
          ...session.undoStack,
          { fen: session.fen, san: entry.san, ...(entry.review ? { review: entry.review } : {}) },
        ],
        redoStack: session.redoStack.slice(1),
        lastMove: lastMoveObj,
      };
    });
  }, [isDrillActive, setSelectedSquare, setPendingPromotion, updateActiveSession]);

  const handleFlip = useCallback(() => {
    updateActiveSession((session) => ({
      ...session,
      orientation: session.orientation === 'white' ? 'black' : 'white',
    }));
  }, [updateActiveSession]);

  const handleReset = () => {
    if (
      (undoStack.length > 0 || redoStack.length > 0) &&
      !window.confirm('Reset this game to the starting position? Its move history will be lost.')
    ) {
      return;
    }
    if (analyzingSessionId === activeSession.id) {
      handleCancelAnalysis();
    }
    setReviewDataBySession((prev) => {
      if (!(activeSession.id in prev)) return prev;
      const next = { ...prev };
      delete next[activeSession.id];
      return next;
    });
    setPvPreview(null);
    setDrillSession(null);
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

  const handleSelectMove = useCallback(
    (targetIndex: number) => {
      setPvPreview(null);
      setDrillSession(null);
      setSelectedSquare(null);
      setPendingPromotion(null);

      updateActiveSession((session) => {
        const allEntries = [...session.undoStack, ...session.redoStack];
        if (allEntries.length === 0) return session;

        const startFen = session.undoStack[0]?.fen ?? session.fen;
        const tempGame = new Chess(startFen);
        const target = Math.max(-1, Math.min(targetIndex, allEntries.length - 1));
        const newUndoStack: HistEntry[] = [];
        const newRedoStack: HistEntry[] = [];
        let boardFen = startFen;
        let lastMoveObj: { from: string; to: string } | null = null;

        for (let i = 0; i < allEntries.length; i++) {
          const entry = allEntries[i];
          const beforeFen = tempGame.fen();
          try {
            const played = tempGame.move(entry.san);
            const afterFen = tempGame.fen();
            if (i <= target) {
              newUndoStack.push({
                fen: beforeFen,
                san: played.san,
                ...(entry.review ? { review: entry.review } : {}),
              });
              boardFen = afterFen;
              if (i === target) {
                lastMoveObj = { from: played.from, to: played.to };
              }
            } else {
              newRedoStack.push({
                fen: afterFen,
                san: played.san,
                ...(entry.review ? { review: entry.review } : {}),
              });
            }
          } catch {
            break;
          }
        }

        return {
          ...session,
          fen: boardFen,
          undoStack: newUndoStack,
          redoStack: newRedoStack,
          lastMove: lastMoveObj,
        };
      });
    },
    [setSelectedSquare, setPendingPromotion, updateActiveSession]
  );

  // Key Moments jumper
  const handleJumpKeyMoment = useCallback(
    (direction: 'prev' | 'next') => {
      if (keyMoments.length === 0) return;
      if (direction === 'next') {
        const nextMoment = keyMoments.find((idx) => idx > activeMoveIndex) ?? keyMoments[0];
        handleSelectMove(nextMoment);
      } else {
        const prevMoments = keyMoments.filter((idx) => idx < activeMoveIndex);
        const target = prevMoments.length > 0 ? prevMoments[prevMoments.length - 1] : keyMoments[keyMoments.length - 1];
        handleSelectMove(target);
      }
    },
    [keyMoments, activeMoveIndex, handleSelectMove]
  );

  // Drill controls
  const handleStartDrills = useCallback(
    (drills: DrillItem[], source: DrillSourceTab) => {
      if (drills.length === 0) return;
      setPvPreview(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      clearConversation();
      setDrillSourceTab(source);
      setDrillSession({
        queue: drills,
        index: 0,
        source,
        status: 'attempt',
        hintTier: 0,
        revealed: false,
        recordedAttempt: false,
      });
    },
    [clearConversation, setSelectedSquare, setPendingPromotion]
  );

  const handleStartRetryMistakes = useCallback(() => {
    if (gameDrills.length === 0) return;
    setSidebarTab('drills');
    handleStartDrills(gameDrills, 'game');
  }, [gameDrills, handleStartDrills]);

  const handleSaveMistakesToDeck = useCallback(() => {
    if (gameDrills.length === 0) return;
    const beforeCount = drillDeck.length;
    const merged = mergeDrills(drillDeck, gameDrills);
    const added = Math.max(0, merged.length - beforeCount);
    setDrillDeck(merged);
    setDrillClock(Date.now());
    setSavedMistakesFeedback(
      added > 0
        ? `Saved ${added} new ${added === 1 ? 'mistake' : 'mistakes'} to your deck.`
        : 'All mistakes from this game are already in your deck.'
    );
    window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setSavedMistakesFeedback(null), 3500);
  }, [drillDeck, gameDrills]);

  const handleRemoveFromDeck = useCallback((id: string) => {
    setDrillDeck((prev) => prev.filter((item) => item.id !== id));
    setDrillClock(Date.now());
  }, []);

  const handleDrillReveal = useCallback(() => {
    if (!drillSession) return;
    const drill = drillSession.queue[drillSession.index];
    const shouldRecordLapse = Boolean(drill && !drillSession.recordedAttempt && drillSession.status !== 'solved');
    setDrillSession((prev) =>
      prev
        ? {
            ...prev,
            hintTier: 3,
            revealed: true,
            recordedAttempt: true,
          }
        : null
    );
    if (shouldRecordLapse && drill) {
      const now = Date.now();
      setDrillDeck((prev) =>
        prev.map((item) => (item.id === drill.id ? recordDrillAttempt(item, false, now) : item))
      );
      setDrillClock(now);
    }
  }, [drillSession]);

  const handleAdvanceDrill = useCallback(() => {
    setSelectedSquare(null);
    setPendingPromotion(null);
    setDrillSession((prev) => {
      if (!prev) return null;
      const nextIndex = prev.index + 1;
      if (nextIndex >= prev.queue.length) {
        return null;
      }
      return {
        ...prev,
        index: nextIndex,
        status: 'attempt',
        hintTier: 0,
        revealed: false,
        recordedAttempt: false,
      };
    });
  }, [setSelectedSquare, setPendingPromotion]);

  const handleAskCoachWhyDrill = useCallback(
    (drill: DrillItem) => {
      setDrillSession(null);
      setPlayMode('analysis');
      setPvPreview(null);
      setSidebarTab('coach');
      pendingDrillExplainRef.current = drill;

      // If this position already exists in the current session's move history, jump straight to it
      const allEntries = [...activeSession.undoStack, ...activeSession.redoStack];
      const normalizedTarget = drill.fen.split(' ').slice(0, 4).join(' ');
      const matchIdx = allEntries.findIndex(
        (entry) => entry.fen.split(' ').slice(0, 4).join(' ') === normalizedTarget
      );
      if (matchIdx >= 0) {
        handleSelectMove(matchIdx - 1);
        return;
      }

      // Otherwise open the drill position in a dedicated analysis tab
      const orientation = drill.fen.split(' ')[1] === 'b' ? 'black' : 'white';
      const newTab = createSession(`Drill: ${drill.bestSan}`, {
        fen: drill.fen,
        orientation,
      });
      setSessions((prev) => [...prev, newTab]);
      setActiveSessionId(newTab.id);
    },
    [activeSession.undoStack, activeSession.redoStack, handleSelectMove, setSessions, setActiveSessionId]
  );

  // Progressive Hints (Play mode or Drill mode)
  const handlePlayModeHint = useCallback(
    (requestedTier?: 1 | 2 | 3) => {
      if (isDrillActive && activeDrill) {
        if (drillSession?.status === 'solved') return;
        const nextTier =
          requestedTier ?? (Math.min(3, (drillSession?.hintTier ?? 0) + 1) as 1 | 2 | 3);
        setDrillSession((prev) => (prev ? { ...prev, hintTier: nextTier } : null));
        return;
      }
      if (playMode === 'analysis') return;
      const currentTier = playHintState.fen === currentFen ? playHintState.tier : 0;
      const nextTier = requestedTier ?? (Math.min(3, currentTier + 1) as 1 | 2 | 3);
      setPlayHintState({ fen: currentFen, tier: nextTier });
      requestHint(nextTier);
    },
    [isDrillActive, activeDrill, drillSession?.hintTier, drillSession?.status, playMode, playHintState, currentFen, requestHint]
  );

  // Annotated PGN export
  const handleExportAnnotatedPgn = useCallback(() => {
    const pgn = exportAnnotatedPgn(activeSession, currentStartFen);
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const safeName = (activeSession.name || 'carlzen-game').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
    anchor.href = url;
    anchor.download = `${safeName}-annotated.pgn`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [activeSession, currentStartFen]);

  // Preference mutators
  const toggleSound = useCallback(() => {
    setPreferences((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }));
  }, []);

  const toggleThreat = useCallback(() => {
    setPreferences((prev) => ({ ...prev, showThreat: !prev.showThreat }));
  }, []);

  // Multi-line PGN / FEN parsing
  const parsedMultiPgnGames = useMemo(() => {
    const trimmed = fenInput.trim();
    if (!trimmed || isValidFen(trimmed)) return [];
    const games = parsePgnGames(trimmed);
    return games.length > 1 ? games : [];
  }, [fenInput]);

  const showImportFeedback = useCallback((msg: string) => {
    setImportFeedback(msg);
    window.clearTimeout(importFeedbackTimerRef.current);
    importFeedbackTimerRef.current = window.setTimeout(() => setImportFeedback(null), 3500);
  }, []);

  const handleSelectParsedPgnGames = useCallback(
    (selected: ParsedPgnGame[]) => {
      if (selected.length === 0) return;
      setPvPreview(null);
      setDrillSession(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      loadParsedPgnGames(selected);
      setFenInput('');
      setFenError('');
      showImportFeedback(
        selected.length === 1
          ? `Loaded "${selected[0].title}".`
          : `Imported ${selected.length} games.`
      );
    },
    [loadParsedPgnGames, setSelectedSquare, setPendingPromotion, showImportFeedback]
  );

  const importSingleFenOrPgn = useCallback(
    (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) {
        setFenError('');
        return;
      }

      if (isValidFen(trimmed)) {
        setPvPreview(null);
        setDrillSession(null);
        updateActiveSession((session) => ({
          ...session,
          fen: new Chess(trimmed).fen(),
          undoStack: [],
          redoStack: [],
          lastMove: null,
        }));
        setSelectedSquare(null);
        setPendingPromotion(null);
        setFenError('');
        setFenInput('');
        showImportFeedback('Loaded FEN position.');
        return;
      }

      const parsedGames = parsePgnGames(trimmed);
      if (parsedGames.length === 1) {
        handleSelectParsedPgnGames(parsedGames);
        return;
      }
      if (parsedGames.length > 1) {
        setFenError('');
        return;
      }

      setFenError('Invalid FEN or PGN string');
    },
    [handleSelectParsedPgnGames, setPendingPromotion, setSelectedSquare, showImportFeedback, updateActiveSession]
  );

  // Debounced auto-import for single FEN or single PGN (multi-game PGN shows picker instead)
  useEffect(() => {
    const trimmed = fenInput.trim();
    if (!trimmed) {
      const clearTimer = window.setTimeout(() => setFenError(''), 0);
      return () => window.clearTimeout(clearTimer);
    }

    const timer = window.setTimeout(() => {
      importSingleFenOrPgn(trimmed);
    }, 450);

    return () => window.clearTimeout(timer);
  }, [fenInput, importSingleFenOrPgn]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isShortcutsOpen) {
          setIsShortcutsOpen(false);
          return;
        }
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
          return;
        }
        if (pendingPromotion) {
          setPendingPromotion(null);
          setSelectedSquare(null);
          return;
        }
        if (activePvPreview) {
          event.preventDefault();
          setPvPreview(null);
          return;
        }
      }

      if (isTypingTarget(event.target)) return;

      const isMac = navigator.platform.toUpperCase().includes('MAC');
      const modifier = isMac ? event.metaKey : event.ctrlKey;
      if (modifier) {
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
        return;
      }

      if (isSettingsOpen || pendingPromotion || event.altKey) return;

      if (event.key === '?') {
        event.preventDefault();
        setIsShortcutsOpen((prev) => !prev);
        return;
      }

      if (isShortcutsOpen) return;

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (activePvPreview) {
          handleStepPreview(-1);
        } else {
          handleUndo();
        }
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (activePvPreview) {
          handleStepPreview(1);
        } else {
          handleRedo();
        }
      } else if (event.key === 'Home') {
        if (fullMoveHistory.length > 0 && !isDrillActive) {
          event.preventDefault();
          handleSelectMove(-1);
        }
      } else if (event.key === 'End') {
        if (fullMoveHistory.length > 0 && !isDrillActive) {
          event.preventDefault();
          handleSelectMove(fullMoveHistory.length - 1);
        }
      } else if (event.key === '[') {
        if (keyMoments.length > 0 && !isDrillActive) {
          event.preventDefault();
          handleJumpKeyMoment('prev');
        }
      } else if (event.key === ']') {
        if (keyMoments.length > 0 && !isDrillActive) {
          event.preventDefault();
          handleJumpKeyMoment('next');
        }
      } else if (event.key === ' ') {
        if (!hideEngineSpoilers && !activePvPreview && bestMoveUCI) {
          event.preventDefault();
          makeBestMove();
        }
      } else {
        const lower = event.key.toLowerCase();
        if (lower === 'f') {
          handleFlip();
        } else if (lower === 't') {
          toggleThreat();
        } else if (lower === 'm') {
          toggleSound();
        } else if (lower === 'h') {
          if (isDrillActive || playMode !== 'analysis') {
            event.preventDefault();
            handlePlayModeHint();
          }
        } else if (lower === 'e') {
          if (!hideEngineSpoilers && bestMoveSAN) {
            event.preventDefault();
            setSidebarTab('coach');
            void fetchCoachingAdvice(currentFen, bestMoveSAN, bestMoveUCI || undefined);
          }
        }
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    isShortcutsOpen,
    isSettingsOpen,
    pendingPromotion,
    activePvPreview,
    handleUndo,
    handleRedo,
    handleStepPreview,
    handleFlip,
    toggleThreat,
    toggleSound,
    handlePlayModeHint,
    handleSelectMove,
    handleJumpKeyMoment,
    makeBestMove,
    fullMoveHistory.length,
    keyMoments.length,
    isDrillActive,
    playMode,
    hideEngineSpoilers,
    bestMoveSAN,
    bestMoveUCI,
    currentFen,
    fetchCoachingAdvice,
    setPendingPromotion,
    setSelectedSquare,
  ]);

  const handleCopyFen = () => {
    navigator.clipboard
      .writeText(displayedFen)
      .then(() => {
        setCopied(true);
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {});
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
      tempGame = new Chess(currentFen);
    }

    navigator.clipboard
      .writeText(tempGame.pgn())
      .then(() => {
        setCopiedPgn(true);
        window.clearTimeout(copyPgnTimerRef.current);
        copyPgnTimerRef.current = window.setTimeout(() => setCopiedPgn(false), 2000);
      })
      .catch(() => {});
  };

  // PWA install prompt handler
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
  }, [setSyncStatus]);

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
  }, [installPromptEvent, setSyncStatus]);

  const themeColors = BOARD_THEME_COLORS[preferences.boardTheme];

  const memoizedChessboard = useMemo(
    () => (
      <Chessboard
        options={{
          id: `board-${activeSessionId}`,
          position: displayedFen,
          boardOrientation: displayedOrientation,
          onPieceDrop: onDrop,
          onSquareClick,
          darkSquareStyle: { backgroundColor: themeColors.dark },
          lightSquareStyle: { backgroundColor: themeColors.light },
          dropSquareStyle: { boxShadow: 'inset 0 0 1px 6px rgba(255,255,255,0.75)' },
          animationDurationInMs: 250,
          squareStyles,
          arrows,
          allowDrawingArrows: !isDrillActive,
        }}
      />
    ),
    [
      activeSessionId,
      displayedFen,
      displayedOrientation,
      onDrop,
      onSquareClick,
      themeColors.dark,
      themeColors.light,
      squareStyles,
      arrows,
      isDrillActive,
    ]
  );

  // Destination-square 9-tier move-grade badge
  const boardGradeBadge = useMemo(() => {
    if (hideEngineSpoilers || previewData || !lastMove || !lastEntry?.review) {
      return null;
    }
    const pos = getSquareCornerPosition(lastMove.to, displayedOrientation);
    if (!pos) return null;
    const rev = lastEntry.review;
    const tooltip = describeReview(lastEntry.san, rev);
    return {
      square: lastMove.to,
      grade: rev.grade,
      glyph: getBadgeGlyph(rev.grade),
      tooltip,
      left: pos.left,
      top: pos.top,
    };
  }, [hideEngineSpoilers, previewData, lastMove, lastEntry, displayedOrientation]);

  const gameStatus = game.isCheckmate()
    ? 'checkmate'
    : game.isStalemate()
    ? 'stalemate'
    : game.isDraw()
    ? 'draw'
    : game.isCheck()
    ? 'check'
    : '';

  const analysisProgress =
    engineDepth > 0 ? Math.min(100, Math.round((analysisDepth / engineDepth) * 100)) : 0;
  const analysisProgressLabel = isAnalyzing ? `Depth ${analysisDepth} / ${engineDepth}` : '';

  const dueDrillsCount = useMemo(() => getDueDrills(drillDeck, drillClock).length, [drillDeck, drillClock]);

  // Numeric eval pill inside vertical eval bar
  const evalBarPercent = hideEngineSpoilers ? 50 : evalPercent;
  const evalBarPill = hideEngineSpoilers
    ? ''
    : formatEvalBarPill(engineScore, game.isCheckmate(), game.isDraw());
  const evalPillIsWhiteSide = evalBarPercent >= 50;
  const evalPillAtTop =
    (displayedOrientation === 'white' && !evalPillIsWhiteSide) ||
    (displayedOrientation === 'black' && evalPillIsWhiteSide);

  const showGameOverReviewBanner =
    playMode !== 'analysis' && !isDrillActive && game.isGameOver() && fullMoveHistory.length > 0;

  const boardHintLabel = isDrillActive
    ? `Hint (${Math.min(3, (drillSession?.hintTier ?? 0) + 1)}/3)`
    : playHintTier > 0
    ? `Hint (${Math.min(3, playHintTier + 1)}/3)`
    : 'Hint';

  return (
    <div className="app-container" data-board-theme={preferences.boardTheme}>
      <SettingsSheet
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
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
        boardTheme={preferences.boardTheme}
        onBoardThemeChange={(boardTheme) => setPreferences((prev) => ({ ...prev, boardTheme }))}
        soundEnabled={preferences.soundEnabled}
        onSoundEnabledChange={(soundEnabled) => setPreferences((prev) => ({ ...prev, soundEnabled }))}
        coachLevel={preferences.coachLevel}
        onCoachLevelChange={(coachLevel) => setPreferences((prev) => ({ ...prev, coachLevel }))}
        coachStyle={preferences.coachStyle}
        onCoachStyleChange={(coachStyle) => setPreferences((prev) => ({ ...prev, coachStyle }))}
      />

      <ShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />

      <Sidebar
        activeTab={sidebarTab}
        onTabChange={setSidebarTab}
        soundEnabled={preferences.soundEnabled}
        onToggleSound={toggleSound}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        dueDrillsCount={dueDrillsCount}
        isLiveSharing={liveState.sharing}
        fenInput={fenInput}
        setFenInput={setFenInput}
        onImportFenOrPgn={() => importSingleFenOrPgn(fenInput)}
        parsedPgnGames={parsedMultiPgnGames}
        onSelectParsedPgnGames={handleSelectParsedPgnGames}
        importFeedback={importFeedback}
        onReset={handleReset}
        fenError={fenError}
        moveHistory={fullMoveHistory}
        activeMoveIndex={activeMoveIndex}
        onSelectMove={handleSelectMove}
        moveReviews={fullMoveReviews}
        evalScores={evalScores}
        firstMoveIsBlack={currentStartFen.split(' ')[1] === 'b'}
        opening={currentOpening}
        onAnalyzeGame={handleAnalyzeGame}
        isAnalyzingGame={isAnalyzingGame && analyzingSessionId === activeSession.id}
        reviewProgress={analyzingSessionId === activeSession.id ? reviewProgress : null}
        onCancelAnalysis={handleCancelAnalysis}
        phaseSummary={activeSessionReview?.phaseSummary ?? null}
        estimatedElo={activeSessionReview?.estimatedElo ?? null}
        keyMoments={keyMoments}
        onJumpKeyMoment={handleJumpKeyMoment}
        retryMistakesCount={gameDrills.length}
        onStartRetryMistakes={handleStartRetryMistakes}
        onSaveMistakesToDeck={handleSaveMistakesToDeck}
        savedMistakesFeedback={savedMistakesFeedback}
        onExportAnnotatedPgn={handleExportAnnotatedPgn}
        engineDepth={engineDepth}
        setEngineDepth={setEngineDepth}
        engineElo={engineElo}
        setEngineElo={setEngineElo}
        eloRange={eloRange}
        showThreat={preferences.showThreat}
        onToggleThreat={toggleThreat}
        aiCoachEnabled={aiCoachEnabled}
        setAiCoachEnabled={setAiCoachEnabled}
        liveSlot={<LivePanel controller={liveController} live={liveState} verdict={lastVerdict} />}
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
          engineLines: enrichedEngineLines,
          onPlayMoveUCI: handlePlayEngineMoveUCI,
          coachLevel: preferences.coachLevel,
          onCoachLevelChange: (coachLevel) => setPreferences((prev) => ({ ...prev, coachLevel })),
          coachStyle: preferences.coachStyle,
          onCoachStyleChange: (coachStyle) => setPreferences((prev) => ({ ...prev, coachStyle })),
          insights: positionInsights,
          threatSan: !hideEngineSpoilers && preferences.showThreat ? threatSan : null,
          onHighlightSquares: (squares) => setConceptHighlightState({ fen: currentFen, squares }),
          coachMessages,
          onAskFollowUp: !hideEngineSpoilers ? askFollowUp : undefined,
          onPreviewVariation: handlePreviewVariation,
          activePreview: activePvPreview
            ? { lineIndex: activePvPreview.lineIndex, plyIndex: activePvPreview.plyIndex }
            : null,
          bookContinuations,
          onPlayBookMove: handlePlayBookMove,
          playedReview: lastEntry?.review ? { san: lastEntry.san, review: lastEntry.review } : null,
          hideEngineLines: hideEngineSpoilers,
          onRequestHint: playMode !== 'analysis' && !isDrillActive ? handlePlayModeHint : undefined,
          hintTier: playHintTier,
        }}
        drillProps={{
          gameDrills,
          deck: drillDeck,
          activeDrill,
          status: drillSession?.status ?? 'attempt',
          queueIndex: drillSession?.index,
          queueTotal: drillSession?.queue.length,
          sourceTab: drillSourceTab,
          onSourceTabChange: setDrillSourceTab,
          hintTier: drillSession?.hintTier ?? 0,
          onHintTierChange: (tier) =>
            setDrillSession((prev) => (prev ? { ...prev, hintTier: tier } : null)),
          onStartDrills: handleStartDrills,
          onStartStarterDrills: () => handleStartDrills([...STARTER_DRILLS], 'deck'),
          onReveal: handleDrillReveal,
          onSkip: handleAdvanceDrill,
          onNext: handleAdvanceDrill,
          onExitDrill: () => setDrillSession(null),
          onRemoveFromDeck: handleRemoveFromDeck,
          onAskCoachWhy: handleAskCoachWhyDrill,
          now: drillClock,
        }}
      />

      <div className="main-board">
        <SessionTabs
          sessions={sessions}
          activeId={activeSessionId}
          onSelect={handleSelectSession}
          onAdd={handleAddSessionTab}
          onClose={handleCloseSessionTab}
          onRename={handleRenameTab}
        />

        {currentOpening && !isDrillActive && (
          <div className="board-opening-banner" title={`${currentOpening.eco}: ${currentOpening.name}`}>
            <span className="opening-eco-badge">{currentOpening.eco}</span>
            <span className="opening-title">{currentOpening.name}</span>
          </div>
        )}

        <BoardControls
          bestMoveSAN={bestMoveSAN}
          evaluation={evaluation}
          canUndo={!isDrillActive && undoStack.length > 0}
          canRedo={!isDrillActive && redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onFlip={handleFlip}
          playMode={playMode}
          onSetPlayMode={handleSetPlayMode}
          showThreat={preferences.showThreat}
          onToggleThreat={!hideEngineSpoilers ? toggleThreat : undefined}
          threatSan={!hideEngineSpoilers ? threatSan : null}
          showHintButton={playMode !== 'analysis' || (isDrillActive && drillSession?.status !== 'solved')}
          onRequestHint={() => handlePlayModeHint()}
          hintLabel={boardHintLabel}
        />

        {/* Non-Destructive PV Preview Strip */}
        {activePvPreview && previewData && (
          <div className="pv-preview-strip" role="region" aria-label="Variation preview">
            <span className="pv-preview-label">
              Previewing <strong>{previewData.sanList.join(' ')}</strong>
            </span>
            <div className="pv-preview-actions">
              <button
                type="button"
                className="btn-secondary pv-strip-btn"
                onClick={() => handleStepPreview(-1)}
                disabled={activePvPreview.plyIndex <= 0}
                aria-label="Previous preview move"
                title="Previous preview move (←)"
              >
                <FaChevronLeft />
              </button>
              <button
                type="button"
                className="btn-secondary pv-strip-btn"
                onClick={() => handleStepPreview(1)}
                disabled={activePvPreview.plyIndex >= activePvPreview.pvUci.length - 1}
                aria-label="Next preview move"
                title="Next preview move (→)"
              >
                <FaChevronRight />
              </button>
              <button
                type="button"
                className="btn-primary pv-strip-btn pv-play-btn"
                onClick={handlePlayPreviewedLine}
                title="Play this previewed variation on the board"
              >
                <FaPlay /> Play
              </button>
              <button
                type="button"
                className="btn-secondary pv-strip-btn"
                onClick={() => setPvPreview(null)}
                aria-label="Exit variation preview"
                title="Exit preview (Esc)"
              >
                <FaTimes /> Exit
              </button>
            </div>
          </div>
        )}

        {/* Inline Post-Game Review Banner in Play-vs-Computer Mode */}
        {showGameOverReviewBanner && (
          <div className="postgame-review-banner" role="status">
            <span className="postgame-review-text">
              {game.isCheckmate()
                ? `Checkmate — ${game.turn() === 'w' ? 'Black' : 'White'} wins!`
                : game.isStalemate()
                ? 'Game drawn by stalemate.'
                : 'Game ended in a draw.'}
            </span>
            <button
              type="button"
              className="btn-primary postgame-review-btn"
              onClick={handleReviewFinishedGame}
            >
              <FaBolt /> Review This Game
            </button>
          </div>
        )}

        <div className="board-wrapper">
          <CapturedPieces
            playerName={displayedOrientation === 'black' ? 'White' : 'Black'}
            captured={
              displayedOrientation === 'black'
                ? materialBalance.white.captured
                : materialBalance.black.captured
            }
            capturedColor={displayedOrientation === 'black' ? 'b' : 'w'}
            advantage={
              displayedOrientation === 'black'
                ? Math.max(0, materialBalance.diff)
                : Math.max(0, -materialBalance.diff)
            }
          />

          <div className="board-with-eval">
            <div
              className={`vertical-eval-bar ${hideEngineSpoilers ? 'eval-bar-muted' : ''}`}
              style={{ flexDirection: displayedOrientation === 'black' ? 'column' : 'column-reverse' }}
              aria-label={evalBarPill ? `Evaluation ${evalBarPill}` : 'Evaluation bar'}
            >
              <div className="vertical-eval-fill" style={{ height: `${evalBarPercent}%` }} />
              {evalBarPill && (
                <span
                  className={`eval-bar-pill ${evalPillAtTop ? 'eval-pill-top' : 'eval-pill-bottom'} ${
                    evalPillIsWhiteSide ? 'eval-pill-white' : 'eval-pill-black'
                  }`}
                >
                  {evalBarPill}
                </span>
              )}
            </div>

            <div className="board-stage">
              <div className="board-surface">{memoizedChessboard}</div>
              {boardGradeBadge && (
                <div
                  className={`board-grade-badge grade-${boardGradeBadge.grade}`}
                  style={{ left: boardGradeBadge.left, top: boardGradeBadge.top }}
                  data-square={boardGradeBadge.square}
                  data-grade={boardGradeBadge.grade}
                  title={boardGradeBadge.tooltip}
                  aria-label={boardGradeBadge.tooltip}
                >
                  {boardGradeBadge.glyph !== null ? boardGradeBadge.glyph : <FaBookOpen />}
                </div>
              )}
            </div>
          </div>

          <CapturedPieces
            playerName={displayedOrientation === 'black' ? 'Black' : 'White'}
            captured={
              displayedOrientation === 'black'
                ? materialBalance.black.captured
                : materialBalance.white.captured
            }
            capturedColor={displayedOrientation === 'black' ? 'w' : 'b'}
            advantage={
              displayedOrientation === 'black'
                ? Math.max(0, -materialBalance.diff)
                : Math.max(0, materialBalance.diff)
            }
          />

          {pendingPromotion && (
            <PromotionModal
              color={displayedGame.turn()}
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
            value={displayedFen}
            className="premium-input fen-readonly"
          />
          <div className="fen-actions">
            <button type="button" className="btn-secondary copy-btn" onClick={handleCopyFen}>
              <FaCopy /> {copied ? 'Copied!' : 'Copy FEN'}
            </button>
            <button type="button" className="btn-secondary copy-btn" onClick={handleCopyPgn}>
              <FaCopy /> {copiedPgn ? 'Copied!' : 'Copy PGN'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
