import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess } from 'chess.js';
import { FaCopy } from 'react-icons/fa';
import { Sidebar } from './Sidebar';
import { BoardControls, type PlayMode } from './BoardControls';
import { CapturedPieces } from './CapturedPieces';
import { getMaterialBalance } from './material';
import { identifyOpening } from './openings';
import { analyzeFullGame } from './gameReviewer';
import { SettingsSheet } from './SettingsSheet';
import { SessionTabs, type HistEntry } from './SessionTabs';
import { applyLivePosition } from './live/applyPosition';
import { grade, movePlayed, winShareLost, type WhiteScore } from './live/review';
import type { LivePosition } from './live/controller';
import { LivePanel } from './live/LivePanel';
import { useLiveController } from './live/useLiveController';
import { PromotionModal } from './PromotionModal';
import { START_FEN, uciToSan } from './sessions';
import { useGameSessionSync } from './useGameSessionSync';
import { useCoach } from './useCoach';
import { useEngineAnalysis } from './useEngineAnalysis';
import { useBoardInteractions } from './useBoardInteractions';
import './App.css';

const WELCOME_DISMISSED_KEY = 'carlzen_welcome_dismissed';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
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

  // 1. Session & Sync management
  const {
    sessions,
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
    handleCloseTab,
    handleRenameTab,
    handleExportSessions,
    handleImportSessions,
  } = useGameSessionSync(isOnline);

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId) || sessions[0],
    [sessions, activeSessionId]
  );

  const game = useMemo(() => new Chess(activeSession.fen), [activeSession.fen]);
  const undoStack = activeSession.undoStack;
  const redoStack = activeSession.redoStack;
  const lastMove = activeSession.lastMove || null;
  const boardOrientation = activeSession.orientation || 'white';

  // 2. Live mode screen controller
  const handleLivePosition = useCallback(
    (position: LivePosition) => {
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

  // UI inputs & general state
  const [fenInput, setFenInput] = useState('');
  const [fenError, setFenError] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedPgn, setCopiedPgn] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(() => localStorage.getItem(WELCOME_DISMISSED_KEY) !== 'true');
  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  // Play vs Computer & Game Review state
  const [playMode, setPlayMode] = useState<PlayMode>('analysis');
  const [isAnalyzingGame, setIsAnalyzingGame] = useState(false);
  const [reviewProgress, setReviewProgress] = useState<{ current: number; total: number } | null>(null);
  const [evalScores, setEvalScores] = useState<WhiteScore[]>([]);
  const gameReviewAbortRef = useRef<AbortController | null>(null);

  const fullMoveHistory = useMemo(() => {
    return [...undoStack, ...redoStack].map((entry) => entry.san);
  }, [undoStack, redoStack]);

  const activeMoveIndex = undoStack.length - 1;

  const fullMoveReviews = useMemo(() => {
    return [...undoStack, ...redoStack].map((entry) => entry.review);
  }, [undoStack, redoStack]);

  const currentOpening = useMemo(() => {
    return identifyOpening(fullMoveHistory, game.fen());
  }, [fullMoveHistory, game]);

  const materialBalance = useMemo(() => {
    return getMaterialBalance(game.fen());
  }, [game]);

  const isComputerTurn = useMemo(() => {
    if (game.isGameOver()) return false;
    if (playMode === 'play-white') return game.turn() === 'b';
    if (playMode === 'play-black') return game.turn() === 'w';
    return false;
  }, [game, playMode]);

  // 4. Engine analysis hook
  const engineProps = useEngineAnalysis({
    fen: game.fen(),
    isGameOver: game.isGameOver(),
    isCheckmate: game.isCheckmate(),
    isStalemate: game.isStalemate(),
    turn: game.turn(),
    onRecordAnalysis: recordAnalysis,
    onRequestCoaching: (f, move, uci) => coach.requestCoachingAdvice(f, move, uci),
    onStopCoaching: () => coach.abortCoaching(),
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
    engineLines,
  } = engineProps;

  // 5. AI Coach feedback hook
  const coach = useCoach({
    fen: game.fen(),
    engineDepth,
    engineScore,
    evaluation,
    multiPvs,
    moveHistory: fullMoveHistory,
    isSharingScreen: liveState.sharing,
    isOnline,
  });

  const { aiCoachEnabled, setAiCoachEnabled, coachAdvice, isCoaching } = coach;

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
    game,
    lastMove,
    undoStack,
    bestMoveUCI,
    multiPvs,
    playMode,
    isComputerTurn,
    updateActiveSession,
  });

  // Computer reply move effect
  useEffect(() => {
    if (!isComputerTurn || !bestMoveUCI || isCoaching) return;
    const timer = setTimeout(() => {
      makeMoveUCI(bestMoveUCI);
    }, 450);
    return () => clearTimeout(timer);
  }, [isComputerTurn, bestMoveUCI, makeMoveUCI, isCoaching]);

  const handleSetPlayMode = useCallback(
    (mode: PlayMode) => {
      setPlayMode(mode);
      if (mode === 'play-white') {
        updateActiveSession((session) => ({ ...session, orientation: 'white' }));
      } else if (mode === 'play-black') {
        updateActiveSession((session) => ({ ...session, orientation: 'black' }));
      }
    },
    [updateActiveSession]
  );

  const makeBestMove = useCallback(() => {
    if (!bestMoveUCI) return;
    makeMoveUCI(bestMoveUCI);
  }, [bestMoveUCI, makeMoveUCI]);

  // Full game review execution
  const handleAnalyzeGame = useCallback(async () => {
    if (fullMoveHistory.length === 0 || isAnalyzingGame) return;
    gameReviewAbortRef.current?.abort();
    gameReviewAbortRef.current = new AbortController();
    setIsAnalyzingGame(true);
    setReviewProgress({ current: 0, total: fullMoveHistory.length + 1 });

    try {
      const allEntries = [...undoStack, ...redoStack];
      const startFen = allEntries[0]?.fen || START_FEN;
      const result = await analyzeFullGame(
        fullMoveHistory,
        startFen,
        10,
        (progress) => setReviewProgress(progress),
        gameReviewAbortRef.current.signal
      );

      setEvalScores(result.positionEvals.map((e) => e.score));

      updateActiveSession((session) => {
        const sessionAllEntries = [...session.undoStack, ...session.redoStack];
        const updated = sessionAllEntries.map((entry, idx) => ({
          ...entry,
          review: result.reviews[idx] ?? entry.review,
        }));
        return {
          ...session,
          undoStack: updated.slice(0, session.undoStack.length),
          redoStack: updated.slice(session.undoStack.length),
        };
      });
    } catch (err: unknown) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        console.error('Game analysis failed:', err);
      }
    } finally {
      setIsAnalyzingGame(false);
      setReviewProgress(null);
    }
  }, [fullMoveHistory, isAnalyzingGame, undoStack, redoStack, updateActiveSession]);

  const handleCancelAnalysis = useCallback(() => {
    gameReviewAbortRef.current?.abort();
    setIsAnalyzingGame(false);
    setReviewProgress(null);
  }, []);

  // Board navigation actions
  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    setSelectedSquare(null);
    setPendingPromotion(null);
    const steps = playMode !== 'analysis' && undoStack.length >= 2 ? 2 : 1;
    const targetEntry = undoStack[undoStack.length - steps];
    const currentFen = game.fen();
    updateActiveSession((session) => {
      const removed = session.undoStack.slice(session.undoStack.length - steps);
      return {
        ...session,
        fen: targetEntry.fen,
        undoStack: session.undoStack.slice(0, session.undoStack.length - steps),
        redoStack: [
          ...removed.map((e, idx) => ({
            fen: idx === 0 ? currentFen : removed[idx - 1].fen,
            san: e.san,
          })),
          ...session.redoStack,
        ],
        lastMove: null,
      };
    });
  }, [undoStack, playMode, game, setSelectedSquare, setPendingPromotion, updateActiveSession]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    setSelectedSquare(null);
    setPendingPromotion(null);
    const entry = redoStack[0];
    const currentFen = game.fen();
    updateActiveSession((session) => ({
      ...session,
      fen: entry.fen,
      undoStack: [...session.undoStack, { fen: currentFen, san: entry.san }],
      redoStack: session.redoStack.slice(1),
      lastMove: null,
    }));
  }, [redoStack, game, setSelectedSquare, setPendingPromotion, updateActiveSession]);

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
      setSelectedSquare(null);
      setPendingPromotion(null);

      updateActiveSession((session) => {
        const allEntries = [...session.undoStack, ...session.redoStack];
        if (allEntries.length === 0) return session;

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
    [setSelectedSquare, setPendingPromotion, updateActiveSession]
  );

  // Keyboard navigation
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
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

      if (isSettingsOpen || event.altKey) return;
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

  // FEN / PGN paste handler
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
  }, [fenInput, setSelectedSquare, setPendingPromotion, updateActiveSession]);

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

  const closeSettingsSheet = useCallback(() => {
    localStorage.setItem(WELCOME_DISMISSED_KEY, 'true');
    setIsSettingsOpen(false);
  }, []);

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
    engineDepth > 0
      ? Math.min(100, Math.round((analysisDepth / engineDepth) * 100))
      : 0;
  const analysisProgressLabel = isAnalyzing ? `Depth ${analysisDepth} / ${engineDepth}` : '';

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
        liveSlot={<LivePanel controller={liveController} live={liveState} verdict={null} />}
        moveReviews={fullMoveReviews}
        evalScores={evalScores}
        opening={currentOpening}
        onAnalyzeGame={handleAnalyzeGame}
        isAnalyzingGame={isAnalyzingGame}
        reviewProgress={reviewProgress}
        onCancelAnalysis={handleCancelAnalysis}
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

        {currentOpening && (
          <div className="board-opening-banner" title={`${currentOpening.eco}: ${currentOpening.name}`}>
            <span className="opening-eco-badge">{currentOpening.eco}</span>
            <span className="opening-title">{currentOpening.name}</span>
          </div>
        )}

        <BoardControls
          bestMoveSAN={bestMoveSAN}
          evaluation={evaluation}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onFlip={handleFlip}
          playMode={playMode}
          onSetPlayMode={handleSetPlayMode}
        />

        <div className="board-wrapper">
          <CapturedPieces
            playerName={boardOrientation === 'black' ? 'White' : 'Black'}
            captured={boardOrientation === 'black' ? materialBalance.white.captured : materialBalance.black.captured}
            capturedColor={boardOrientation === 'black' ? 'w' : 'b'}
            advantage={boardOrientation === 'black' ? Math.max(0, materialBalance.diff) : Math.max(0, -materialBalance.diff)}
          />

          <div className="board-with-eval">
            <div
              className="vertical-eval-bar"
              style={{ flexDirection: boardOrientation === 'black' ? 'column' : 'column-reverse' }}
            >
              <div className="vertical-eval-fill" style={{ height: `${evalPercent}%` }} />
            </div>
            {memoizedChessboard}
          </div>

          <CapturedPieces
            playerName={boardOrientation === 'black' ? 'Black' : 'White'}
            captured={boardOrientation === 'black' ? materialBalance.black.captured : materialBalance.white.captured}
            capturedColor={boardOrientation === 'black' ? 'b' : 'w'}
            advantage={boardOrientation === 'black' ? Math.max(0, -materialBalance.diff) : Math.max(0, materialBalance.diff)}
          />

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
