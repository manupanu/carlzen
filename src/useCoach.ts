import { useState, useEffect, useRef, useCallback } from 'react';
import { getCoachFeedback, type CoachLine } from './ai';
import { uciLineToSan, type MultiPvLine } from './sessions';

const AI_COACH_KEY = 'carlzen_ai_coach';
const LIVE_COACH_DELAY_MS = 2000;

interface UseCoachProps {
  fen: string;
  engineDepth: number;
  engineScore: { cp?: number; mate?: number } | null;
  evaluation: string;
  multiPvs: MultiPvLine[];
  moveHistory: string[];
  isSharingScreen: boolean;
  isOnline: boolean;
}

export function useCoach({
  fen,
  engineDepth,
  engineScore,
  evaluation,
  multiPvs,
  moveHistory,
  isSharingScreen,
  isOnline,
}: UseCoachProps) {
  const [aiCoachEnabled, setAiCoachEnabled] = useState(() => {
    const saved = localStorage.getItem(AI_COACH_KEY);
    return saved !== null ? saved === 'true' : false;
  });
  const [coachAdvice, setCoachAdvice] = useState('');
  const [isCoaching, setIsCoaching] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const coachRequestIdRef = useRef(0);
  const coachPositionKeyRef = useRef('');
  const coachTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const aiCoachEnabledRef = useRef(aiCoachEnabled);
  const engineDepthRef = useRef(engineDepth);
  const engineScoreRef = useRef(engineScore);
  const evaluationRef = useRef(evaluation);
  const multiPvsRef = useRef(multiPvs);
  const moveHistoryRef = useRef(moveHistory);
  const fenRef = useRef(fen);
  const isSharingScreenRef = useRef(isSharingScreen);
  const isOnlineRef = useRef(isOnline);

  useEffect(() => {
    aiCoachEnabledRef.current = aiCoachEnabled;
  }, [aiCoachEnabled]);

  useEffect(() => {
    engineDepthRef.current = engineDepth;
  }, [engineDepth]);

  useEffect(() => {
    engineScoreRef.current = engineScore;
  }, [engineScore]);

  useEffect(() => {
    evaluationRef.current = evaluation;
  }, [evaluation]);

  useEffect(() => {
    multiPvsRef.current = multiPvs;
  }, [multiPvs]);

  useEffect(() => {
    moveHistoryRef.current = moveHistory;
  }, [moveHistory]);

  useEffect(() => {
    fenRef.current = fen;
  }, [fen]);

  useEffect(() => {
    isSharingScreenRef.current = isSharingScreen;
  }, [isSharingScreen]);

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  useEffect(() => {
    localStorage.setItem(AI_COACH_KEY, String(aiCoachEnabled));
    if (!aiCoachEnabled) {
      clearTimeout(coachTimerRef.current);
      abortControllerRef.current?.abort();
      coachRequestIdRef.current += 1;
      coachPositionKeyRef.current = '';
      const timer = setTimeout(() => {
        setCoachAdvice('');
        setIsCoaching(false);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [aiCoachEnabled]);

  useEffect(() => {
    return () => {
      clearTimeout(coachTimerRef.current);
      abortControllerRef.current?.abort();
    };
  }, []);

  const fetchCoachingAdvice = useCallback(async (targetFen: string, move: string, moveUci?: string) => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = new AbortController();
    const requestId = coachRequestIdRef.current + 1;
    coachRequestIdRef.current = requestId;
    setIsCoaching(true);

    if (!isOnlineRef.current) {
      coachPositionKeyRef.current = '';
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
        san: uciLineToSan(targetFen, line.pv.slice(0, 6)),
      }));

    let receivedChunk = false;

    try {
      await getCoachFeedback(
        {
          fen: targetFen,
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
      if (coachRequestIdRef.current !== requestId) {
        return;
      }

      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }

      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'Coach service temporarily unavailable.';

      coachPositionKeyRef.current = '';
      setCoachAdvice(`Unable to generate coach summary: ${message}`);
    } finally {
      if (coachRequestIdRef.current === requestId) {
        setIsCoaching(false);
      }
    }
  }, []);

  const requestCoachingAdvice = useCallback(
    (targetFen: string, move: string, moveUci: string | undefined) => {
      if (!aiCoachEnabledRef.current || coachPositionKeyRef.current === targetFen) {
        return;
      }

      const run = () => {
        if (!aiCoachEnabledRef.current || coachPositionKeyRef.current === targetFen) {
          return;
        }
        coachPositionKeyRef.current = targetFen;
        void fetchCoachingAdvice(targetFen, move, moveUci);
      };

      clearTimeout(coachTimerRef.current);
      if (isSharingScreenRef.current) {
        // following a screen: only explain a position once it has stayed on the board for a moment
        coachTimerRef.current = setTimeout(() => {
          if (fenRef.current === targetFen) {
            run();
          }
        }, LIVE_COACH_DELAY_MS);
      } else {
        run();
      }
    },
    [fetchCoachingAdvice]
  );

  const abortCoaching = useCallback(() => {
    clearTimeout(coachTimerRef.current);
    abortControllerRef.current?.abort();
    coachRequestIdRef.current += 1;
    coachPositionKeyRef.current = '';
    setIsCoaching(false);
  }, []);

  return {
    aiCoachEnabled,
    setAiCoachEnabled,
    coachAdvice,
    setCoachAdvice,
    isCoaching,
    requestCoachingAdvice,
    fetchCoachingAdvice,
    abortCoaching,
  };
}
