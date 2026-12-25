import { useState, useEffect, useRef, useCallback } from 'react';
import {
  getCoachFeedback,
  type CoachConversationTurn,
  type CoachInsightsPayload,
  type CoachLevel,
  type CoachLine,
  type CoachMode,
  type CoachRequestPayload,
  type CoachStyle,
} from './ai';
import type { PositionInsights } from './chessInsights';
import type { Grade, MoveReview } from './live/review';
import { uciLineToSan, type MultiPvLine } from './sessions';

const AI_COACH_KEY = 'carlzen_ai_coach';
const LIVE_COACH_DELAY_MS = 2000;
const MAX_CONVERSATION_TURNS = 6;

const REVIEW_TRIGGER_GRADES = new Set<Grade>([
  'blunder',
  'mistake',
  'inaccuracy',
  'missed_win',
  'brilliant',
  'great',
]);

export interface CoachChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: CoachMode;
}

export interface UseCoachProps {
  fen: string;
  engineDepth: number;
  engineScore: { cp?: number; mate?: number } | null;
  evaluation: string;
  multiPvs: MultiPvLine[];
  moveHistory: string[];
  isSharingScreen: boolean;
  isOnline: boolean;
  coachLevel?: CoachLevel;
  coachStyle?: CoachStyle;
  opening?: { eco: string; name: string } | null;
  insights?: PositionInsights | null;
  threatSan?: string | null;
  playedMove?: string | null;
  playedReview?: MoveReview | null;
}

function buildInsightsPayload(
  insights: PositionInsights | null | undefined,
  threatSan: string | null | undefined
): CoachInsightsPayload | undefined {
  const threat = threatSan?.trim() || undefined;
  if (!insights && !threat) return undefined;

  const payload: CoachInsightsPayload = {};
  if (insights?.phase) payload.phase = insights.phase;
  if (insights && insights.motifs.length > 0) {
    payload.motifs = insights.motifs.map((m) => m.label).slice(0, 6);
  }
  if (insights && insights.positionalSummary.length > 0) {
    payload.positionalFactors = insights.positionalSummary.slice(0, 6);
  }
  if (threat) payload.threat = threat;

  return Object.keys(payload).length > 0 ? payload : undefined;
}

function shouldReviewPlayedMove(
  playedMove: string | null | undefined,
  playedReview: MoveReview | null | undefined
): boolean {
  return Boolean(playedMove && playedReview && REVIEW_TRIGGER_GRADES.has(playedReview.grade));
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
  coachLevel,
  coachStyle,
  opening,
  insights,
  threatSan,
  playedMove,
  playedReview,
}: UseCoachProps) {
  const [aiCoachEnabled, setAiCoachEnabled] = useState(() => {
    const saved = localStorage.getItem(AI_COACH_KEY);
    return saved !== null ? saved === 'true' : false;
  });
  const [adviceState, setAdviceState] = useState<{ fen: string; text: string }>({
    fen,
    text: '',
  });
  const [isCoaching, setIsCoaching] = useState(false);
  const [conversationState, setConversationState] = useState<{
    fen: string;
    messages: CoachChatMessage[];
  }>({ fen, messages: [] });

  const coachAdvice = adviceState.fen === fen ? adviceState.text : '';
  const coachMessages = conversationState.fen === fen ? conversationState.messages : [];

  const abortControllerRef = useRef<AbortController | null>(null);
  const coachRequestIdRef = useRef(0);
  const coachPositionKeyRef = useRef('');
  const coachTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const messageIdCounterRef = useRef(0);
  const lastBestMoveRef = useRef<{ fen: string; move: string; moveUci?: string } | null>(null);
  const conversationStateRef = useRef(conversationState);
  const wasEnabledRef = useRef(aiCoachEnabled);

  const aiCoachEnabledRef = useRef(aiCoachEnabled);
  const engineDepthRef = useRef(engineDepth);
  const engineScoreRef = useRef(engineScore);
  const evaluationRef = useRef(evaluation);
  const multiPvsRef = useRef(multiPvs);
  const moveHistoryRef = useRef(moveHistory);
  const fenRef = useRef(fen);
  const isSharingScreenRef = useRef(isSharingScreen);
  const isOnlineRef = useRef(isOnline);
  const coachLevelRef = useRef(coachLevel);
  const coachStyleRef = useRef(coachStyle);
  const openingRef = useRef(opening);
  const insightsRef = useRef(insights);
  const threatSanRef = useRef(threatSan);
  const playedMoveRef = useRef(playedMove);
  const playedReviewRef = useRef(playedReview);

  useEffect(() => {
    conversationStateRef.current = conversationState;
  }, [conversationState]);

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
    coachLevelRef.current = coachLevel;
  }, [coachLevel]);

  useEffect(() => {
    coachStyleRef.current = coachStyle;
  }, [coachStyle]);

  useEffect(() => {
    openingRef.current = opening;
  }, [opening]);

  useEffect(() => {
    insightsRef.current = insights;
  }, [insights]);

  useEffect(() => {
    threatSanRef.current = threatSan;
  }, [threatSan]);

  useEffect(() => {
    playedMoveRef.current = playedMove;
  }, [playedMove]);

  useEffect(() => {
    playedReviewRef.current = playedReview;
  }, [playedReview]);

  // Reset stored conversation and advice cleanly when the board position changes
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setConversationState((prev) => (prev.fen === fen ? prev : { fen, messages: [] }));
      setAdviceState((prev) => (prev.fen === fen ? prev : { fen, text: '' }));
    });
    return () => {
      cancelled = true;
    };
  }, [fen]);

  useEffect(() => {
    localStorage.setItem(AI_COACH_KEY, String(aiCoachEnabled));
    const wasEnabled = wasEnabledRef.current;
    wasEnabledRef.current = aiCoachEnabled;

    if (wasEnabled && !aiCoachEnabled) {
      clearTimeout(coachTimerRef.current);
      abortControllerRef.current?.abort();
      const disabledReqId = coachRequestIdRef.current + 1;
      coachRequestIdRef.current = disabledReqId;
      coachPositionKeyRef.current = '';
      const timer = setTimeout(() => {
        if (coachRequestIdRef.current !== disabledReqId) {
          return;
        }
        const currentFen = fenRef.current;
        setAdviceState({ fen: currentFen, text: '' });
        const cleared = { fen: currentFen, messages: [] };
        conversationStateRef.current = cleared;
        setConversationState(cleared);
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

  const setCoachAdvice = useCallback((value: string | ((prev: string) => string)) => {
    setAdviceState((prev) => {
      const currentFen = fenRef.current;
      const base = prev.fen === currentFen ? prev.text : '';
      const nextText = typeof value === 'function' ? value(base) : value;
      return { fen: currentFen, text: nextText };
    });
  }, []);

  const nextMessageId = useCallback((prefix: string) => {
    messageIdCounterRef.current += 1;
    return `${prefix}-${messageIdCounterRef.current}`;
  }, []);

  const buildTopLines = useCallback((targetFen: string): CoachLine[] => {
    return multiPvsRef.current
      .slice()
      .sort((a, b) => a.multipv - b.multipv)
      .map((line) => ({
        rank: line.multipv,
        cp: line.cp,
        mate: line.mate,
        uci: line.pv.slice(0, 6),
        san: uciLineToSan(targetFen, line.pv.slice(0, 6)),
      }));
  }, []);

  const resolveCurrentBestMove = useCallback(
    (targetFen: string, topLines: CoachLine[]): { move: string; moveUci?: string } => {
      const primary = topLines[0];
      if (primary && primary.san[0]) {
        return { move: primary.san[0], moveUci: primary.uci[0] };
      }
      if (lastBestMoveRef.current && lastBestMoveRef.current.fen === targetFen) {
        return {
          move: lastBestMoveRef.current.move,
          moveUci: lastBestMoveRef.current.moveUci,
        };
      }
      if (playedMoveRef.current) {
        return { move: playedMoveRef.current };
      }
      return { move: '' };
    },
    []
  );

  const buildCommonPayload = useCallback(
    (
      targetFen: string,
      move: string,
      moveUci: string | undefined,
      topLines: CoachLine[],
      mode: CoachMode,
      extras?: {
        hintTier?: 1 | 2 | 3;
        question?: string;
        conversation?: CoachConversationTurn[];
      }
    ): CoachRequestPayload => {
      const insightsPayload = buildInsightsPayload(insightsRef.current, threatSanRef.current);
      const currentOpening = openingRef.current;
      const currentPlayedMove = playedMoveRef.current;
      const currentPlayedReview = playedReviewRef.current;

      return {
        fen: targetFen,
        move,
        ...(moveUci ? { moveUci } : {}),
        evaluation: evaluationRef.current,
        scoreCp: engineScoreRef.current?.cp,
        scoreMate: engineScoreRef.current?.mate,
        engineDepth: engineDepthRef.current,
        topLines,
        recentMoves: moveHistoryRef.current.slice(-8),
        ...(coachLevelRef.current ? { coachLevel: coachLevelRef.current } : {}),
        ...(coachStyleRef.current ? { coachStyle: coachStyleRef.current } : {}),
        mode,
        ...(currentOpening ? { opening: { eco: currentOpening.eco, name: currentOpening.name } } : {}),
        ...(insightsPayload ? { insights: insightsPayload } : {}),
        ...(currentPlayedMove ? { playedMove: currentPlayedMove } : {}),
        ...(currentPlayedReview
          ? { playedGrade: currentPlayedReview.grade, lostPct: currentPlayedReview.lostPct }
          : {}),
        ...(extras?.hintTier !== undefined ? { hintTier: extras.hintTier } : {}),
        ...(extras?.question !== undefined ? { question: extras.question } : {}),
        ...(extras?.conversation && extras.conversation.length > 0
          ? { conversation: extras.conversation }
          : {}),
      };
    },
    []
  );

  const upsertAssistantMessage = useCallback(
    (targetFen: string, messageId: string, chunk: string, mode: CoachMode, replaceAllMessages: boolean) => {
      setConversationState((prev) => {
        const base = !replaceAllMessages && prev.fen === targetFen ? prev.messages : [];
        const existingIdx = base.findIndex((m) => m.id === messageId);
        let nextMessages: CoachChatMessage[];
        if (existingIdx >= 0) {
          nextMessages = base.map((m, idx) =>
            idx === existingIdx ? { ...m, content: m.content + chunk } : m
          );
        } else {
          nextMessages = [...base, { id: messageId, role: 'assistant', content: chunk, mode }];
        }
        const nextState = { fen: targetFen, messages: nextMessages };
        conversationStateRef.current = nextState;
        return nextState;
      });
    },
    []
  );

  const runCoachRequest = useCallback(
    async ({
      targetFen,
      move,
      moveUci,
      mode,
      hintTier,
      question,
      conversation,
      replaceConversation,
      resetPositionKeyOnError,
    }: {
      targetFen: string;
      move: string;
      moveUci?: string;
      mode: CoachMode;
      hintTier?: 1 | 2 | 3;
      question?: string;
      conversation?: CoachConversationTurn[];
      replaceConversation: boolean;
      resetPositionKeyOnError: boolean;
    }) => {
      clearTimeout(coachTimerRef.current);
      abortControllerRef.current?.abort();
      abortControllerRef.current = new AbortController();
      const requestId = coachRequestIdRef.current + 1;
      coachRequestIdRef.current = requestId;
      setAdviceState({ fen: targetFen, text: '' });
      setIsCoaching(true);

      if (!isOnlineRef.current) {
        if (resetPositionKeyOnError) {
          coachPositionKeyRef.current = '';
        }
        const offlineMsg =
          'AI Coach is unavailable offline. Please rely on local Stockfish evaluation.';
        setAdviceState({ fen: targetFen, text: offlineMsg });
        const offlineId = nextMessageId('assistant');
        upsertAssistantMessage(targetFen, offlineId, offlineMsg, mode, replaceConversation);
        setIsCoaching(false);
        return;
      }

      const topLines = buildTopLines(targetFen);
      const payload = buildCommonPayload(targetFen, move, moveUci, topLines, mode, {
        hintTier,
        question,
        conversation,
      });

      const assistantId = nextMessageId('assistant');
      let receivedChunk = false;

      try {
        await getCoachFeedback(
          payload,
          (chunk) => {
            if (coachRequestIdRef.current !== requestId) {
              return;
            }

            if (!receivedChunk) {
              receivedChunk = true;
              setAdviceState({ fen: targetFen, text: chunk });
              upsertAssistantMessage(targetFen, assistantId, chunk, mode, replaceConversation);
              return;
            }

            setAdviceState((prev) => ({
              fen: targetFen,
              text: (prev.fen === targetFen ? prev.text : '') + chunk,
            }));
            upsertAssistantMessage(targetFen, assistantId, chunk, mode, false);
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

        if (resetPositionKeyOnError) {
          coachPositionKeyRef.current = '';
        }
        const errorText = `Unable to generate coach summary: ${message}`;
        setAdviceState({ fen: targetFen, text: errorText });
        upsertAssistantMessage(targetFen, assistantId, errorText, mode, replaceConversation);
      } finally {
        if (coachRequestIdRef.current === requestId) {
          setIsCoaching(false);
        }
      }
    },
    [buildCommonPayload, buildTopLines, nextMessageId, upsertAssistantMessage]
  );

  const fetchCoachingAdvice = useCallback(
    async (targetFen: string, move: string, moveUci?: string) => {
      lastBestMoveRef.current = { fen: targetFen, move, moveUci };
      const mode: CoachMode = shouldReviewPlayedMove(
        playedMoveRef.current,
        playedReviewRef.current
      )
        ? 'review-move'
        : 'explain';

      await runCoachRequest({
        targetFen,
        move,
        moveUci,
        mode,
        replaceConversation: true,
        resetPositionKeyOnError: true,
      });
    },
    [runCoachRequest]
  );

  const requestCoachingAdvice = useCallback(
    (targetFen: string, move: string, moveUci: string | undefined) => {
      lastBestMoveRef.current = { fen: targetFen, move, moveUci };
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

  const askFollowUp = useCallback(
    (question: string) => {
      const trimmed = question.trim();
      if (!trimmed) return;

      const targetFen = fenRef.current;
      const topLines = buildTopLines(targetFen);
      const { move, moveUci } = resolveCurrentBestMove(targetFen, topLines);

      const priorMessages =
        conversationStateRef.current.fen === targetFen ? conversationStateRef.current.messages : [];
      const priorConversation: CoachConversationTurn[] = priorMessages
        .slice(-MAX_CONVERSATION_TURNS)
        .map((msg) => ({ role: msg.role, content: msg.content }));

      const userMessage: CoachChatMessage = {
        id: nextMessageId('user'),
        role: 'user',
        content: trimmed,
        mode: 'followup',
      };

      const nextState = { fen: targetFen, messages: [...priorMessages, userMessage] };
      conversationStateRef.current = nextState;
      setConversationState(nextState);

      if (!move) {
        const waitingMsg =
          'Waiting for Stockfish to finish analyzing this position before answering.';
        setAdviceState({ fen: targetFen, text: waitingMsg });
        upsertAssistantMessage(targetFen, nextMessageId('assistant'), waitingMsg, 'followup', false);
        return;
      }

      void runCoachRequest({
        targetFen,
        move,
        moveUci,
        mode: 'followup',
        question: trimmed,
        conversation: priorConversation,
        replaceConversation: false,
        resetPositionKeyOnError: false,
      });
    },
    [buildTopLines, nextMessageId, resolveCurrentBestMove, runCoachRequest, upsertAssistantMessage]
  );

  const requestHint = useCallback(
    (tier: 1 | 2 | 3) => {
      const targetFen = fenRef.current;
      const topLines = buildTopLines(targetFen);
      const { move, moveUci } = resolveCurrentBestMove(targetFen, topLines);

      const priorMessages =
        conversationStateRef.current.fen === targetFen ? conversationStateRef.current.messages : [];
      const priorConversation: CoachConversationTurn[] = priorMessages
        .slice(-MAX_CONVERSATION_TURNS)
        .map((msg) => ({ role: msg.role, content: msg.content }));

      if (!move) {
        const waitingMsg =
          'Waiting for Stockfish to finish analyzing this position before giving a hint.';
        setAdviceState({ fen: targetFen, text: waitingMsg });
        upsertAssistantMessage(targetFen, nextMessageId('assistant'), waitingMsg, 'hint', false);
        return;
      }

      void runCoachRequest({
        targetFen,
        move,
        moveUci,
        mode: 'hint',
        hintTier: tier,
        conversation: priorConversation,
        replaceConversation: false,
        resetPositionKeyOnError: false,
      });
    },
    [buildTopLines, nextMessageId, resolveCurrentBestMove, runCoachRequest, upsertAssistantMessage]
  );

  const abortCoaching = useCallback(() => {
    clearTimeout(coachTimerRef.current);
    abortControllerRef.current?.abort();
    coachRequestIdRef.current += 1;
    coachPositionKeyRef.current = '';
    setIsCoaching(false);
  }, []);

  const clearConversation = useCallback(() => {
    abortCoaching();
    const currentFen = fenRef.current;
    setAdviceState({ fen: currentFen, text: '' });
    const cleared = { fen: currentFen, messages: [] };
    conversationStateRef.current = cleared;
    setConversationState(cleared);
  }, [abortCoaching]);

  return {
    aiCoachEnabled,
    setAiCoachEnabled,
    coachAdvice,
    setCoachAdvice,
    coachMessages,
    isCoaching,
    requestCoachingAdvice,
    fetchCoachingAdvice,
    askFollowUp,
    requestHint,
    clearConversation,
    abortCoaching,
  };
}
