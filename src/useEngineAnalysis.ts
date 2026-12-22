import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Engine } from './engine';
import { cpToPercent, isSamePvLine, uciLineToSan, uciToSan, type MultiPvLine } from './sessions';
import type { WhiteScore } from './live/review';
import type { EngineLineDisplay } from './CoachPanel';

const ENGINE_DEPTH_KEY = 'carlzen_engine_depth';
const ENGINE_ELO_KEY = 'carlzen_engine_elo';
const PREVIEW_ENGINE_DEPTH = 4;
const EMPTY_PVS: MultiPvLine[] = [];

interface UseEngineAnalysisProps {
  fen: string;
  isGameOver: boolean;
  isCheckmate: boolean;
  isStalemate: boolean;
  turn: 'w' | 'b';
  onRecordAnalysis: (fen: string, score: WhiteScore, bestUci?: string) => void;
  onRequestCoaching: (fen: string, move: string, moveUci?: string) => void;
  onStopCoaching: () => void;
}

export function useEngineAnalysis({
  fen,
  isGameOver,
  isCheckmate,
  isStalemate,
  turn,
  onRecordAnalysis,
  onRequestCoaching,
  onStopCoaching,
}: UseEngineAnalysisProps) {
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

  const [engineElo, setEngineElo] = useState<number | null>(() => {
    const saved = Number(localStorage.getItem(ENGINE_ELO_KEY));
    return Number.isFinite(saved) && saved > 0 ? saved : null;
  });

  const [eloRange, setEloRange] = useState({ min: 1320, max: 3190 });
  const [multiPvs, setMultiPvs] = useState<MultiPvLine[]>([]);
  const [resultFen, setResultFen] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStatus, setAnalysisStatus] = useState('');
  const [analysisDepth, setAnalysisDepth] = useState(0);
  const [analysisStage, setAnalysisStage] = useState<'idle' | 'preview' | 'full'>('idle');

  const engineRef = useRef<Engine | null>(null);
  const activeSearchIdRef = useRef(0);
  const analysisTargetDepthRef = useRef(engineDepth);
  const analysisPreviewDepthRef = useRef(Math.min(engineDepth, PREVIEW_ENGINE_DEPTH));
  const analysisFenRef = useRef(fen);
  const analysisNeedsFullSearchRef = useRef(false);
  const latestTopRef = useRef<{ fen: string; score: WhiteScore; bestUci?: string } | null>(null);

  const onRecordAnalysisRef = useRef(onRecordAnalysis);
  const onRequestCoachingRef = useRef(onRequestCoaching);
  const onStopCoachingRef = useRef(onStopCoaching);

  useEffect(() => {
    onRecordAnalysisRef.current = onRecordAnalysis;
    onRequestCoachingRef.current = onRequestCoaching;
    onStopCoachingRef.current = onStopCoaching;
  });

  useEffect(() => {
    localStorage.setItem(ENGINE_DEPTH_KEY, String(engineDepth));
  }, [engineDepth]);

  useEffect(() => {
    localStorage.setItem(ENGINE_ELO_KEY, engineElo === null ? '' : String(engineElo));
    engineRef.current?.setStrength(engineElo);
  }, [engineElo, isEngineReady]);

  const prepareAnalysisSearch = useCallback((targetFen: string, depth: number, statusLabel: string) => {
    analysisTargetDepthRef.current = depth;
    analysisFenRef.current = targetFen;
    analysisPreviewDepthRef.current = depth > PREVIEW_ENGINE_DEPTH ? PREVIEW_ENGINE_DEPTH : depth;
    analysisNeedsFullSearchRef.current = depth > PREVIEW_ENGINE_DEPTH;
    latestTopRef.current = null;
    setResultFen(targetFen);
    setEngineScore(null);
    setAnalysisStatus(statusLabel);
    setAnalysisDepth(0);
    setAnalysisStage('preview');
    setIsAnalyzing(true);
  }, []);

  // Initialize engine worker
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
        const targetFen = analysisFenRef.current;
        setResultFen(targetFen);
        setBestMoveUCI(uciMove);
        let resolvedMoveText = uciMove;

        try {
          const san = uciToSan(targetFen, uciMove);
          setBestMoveSAN(san);
          resolvedMoveText = san;
        } catch {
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
            targetFen,
            analysisTargetDepthRef.current,
            nextSearchId
          );
        } else {
          onRequestCoachingRef.current(targetFen, resolvedMoveText, uciMove);
          const top = latestTopRef.current;
          if (top && top.fen === targetFen) {
            onRecordAnalysisRef.current(top.fen, top.score, top.bestUci);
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
        const targetFen = analysisFenRef.current;

        setResultFen(targetFen);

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
              setBestMoveSAN(uciToSan(targetFen, firstMove));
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
              fen: targetFen,
              score: mate !== undefined ? { mate } : { cp },
              bestUci: firstMove && firstMove.length >= 4 ? firstMove : undefined,
            };
          }
        }
      }
    });

    return () => engineRef.current?.quit();
  }, []);

  // Position, depth, or engine-readiness change trigger
  useEffect(() => {
    if (!engineRef.current) {
      return;
    }

    activeSearchIdRef.current += 1;
    engineRef.current.stop();
    onStopCoachingRef.current();

    if (isGameOver) {
      const timer = window.setTimeout(() => {
        setResultFen(fen);
        setMultiPvs([]);
        setBestMoveUCI('');
        setBestMoveSAN('');
        setEngineScore(null);
        latestTopRef.current = null;
        if (isCheckmate) {
          const winner = turn === 'w' ? 'Black' : 'White';
          setEvaluation(`Checkmate · ${winner} wins`);
          setEvalPercent(winner === 'White' ? 100 : 0);
        } else if (isStalemate) {
          setEvaluation('Stalemate · Draw');
          setEvalPercent(50);
        } else {
          setEvaluation('Draw');
          setEvalPercent(50);
        }
        setIsAnalyzing(false);
        setAnalysisStage('idle');
        setAnalysisStatus('');
        setAnalysisDepth(0);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    if (!isEngineReady) {
      return;
    }

    const timerId = window.setTimeout(() => {
      setMultiPvs([]);
      setBestMoveUCI('');
      setBestMoveSAN('');

      prepareAnalysisSearch(
        fen,
        engineDepth,
        engineDepth > PREVIEW_ENGINE_DEPTH
          ? `Previewing at depth ${PREVIEW_ENGINE_DEPTH} of ${engineDepth}…`
          : `Analyzing position at depth ${engineDepth}…`
      );

      const searchId = activeSearchIdRef.current + 1;
      activeSearchIdRef.current = searchId;
      engineRef.current?.evaluatePosition(
        fen,
        Math.min(engineDepth, PREVIEW_ENGINE_DEPTH),
        searchId
      );
    }, 150);

    return () => {
      window.clearTimeout(timerId);
      activeSearchIdRef.current += 1;
      engineRef.current?.stop();
    };
  }, [fen, engineDepth, isEngineReady, isGameOver, isCheckmate, isStalemate, turn, prepareAnalysisSearch]);

  const isFreshResult = resultFen === fen;
  const visibleMultiPvs = isFreshResult && !isGameOver ? multiPvs : EMPTY_PVS;
  const visibleBestMoveUCI = isFreshResult && !isGameOver ? bestMoveUCI : '';
  const visibleBestMoveSAN = isFreshResult && !isGameOver ? bestMoveSAN : '';
  const visibleEvaluation = isFreshResult || isGameOver ? evaluation : '';
  const visibleEngineScore = isFreshResult && !isGameOver ? engineScore : null;
  const visibleIsAnalyzing = isGameOver ? false : isFreshResult ? isAnalyzing : isEngineReady;
  const visibleAnalysisDepth = isFreshResult && !isGameOver ? analysisDepth : 0;
  const visibleAnalysisStatus = isFreshResult && !isGameOver ? analysisStatus : '';
  const visibleAnalysisStage = isFreshResult && !isGameOver ? analysisStage : 'idle';

  const engineLines: EngineLineDisplay[] = useMemo(() => {
    if (visibleMultiPvs.length === 0) {
      return [];
    }

    return visibleMultiPvs.map((line) => {
      const evalStr =
        line.mate !== undefined
          ? `M${line.mate > 0 ? `+${line.mate}` : line.mate}`
          : line.cp !== undefined
          ? `${line.cp > 0 ? `+${(line.cp / 100).toFixed(1)}` : (line.cp / 100).toFixed(1)}`
          : '—';

      const firstUci = line.pv[0] || '';
      const sanMoves = uciLineToSan(fen, line.pv.slice(0, 5));

      return {
        rank: line.multipv,
        evalStr,
        sanMoves: sanMoves.length > 0 ? sanMoves : line.pv.slice(0, 4),
        uciMove: firstUci,
      };
    });
  }, [visibleMultiPvs, fen]);

  const stopEngine = useCallback(() => {
    activeSearchIdRef.current += 1;
    engineRef.current?.stop();
  }, []);

  return {
    isEngineReady,
    bestMoveUCI: visibleBestMoveUCI,
    bestMoveSAN: visibleBestMoveSAN,
    evaluation: visibleEvaluation,
    evalPercent,
    engineScore: visibleEngineScore,
    engineDepth,
    setEngineDepth,
    engineElo,
    setEngineElo,
    eloRange,
    multiPvs: visibleMultiPvs,
    isAnalyzing: visibleIsAnalyzing,
    analysisStatus: visibleAnalysisStatus,
    analysisDepth: visibleAnalysisDepth,
    analysisStage: visibleAnalysisStage,
    analysisFen: resultFen,
    engineLines,
    stopEngine,
  };
}
