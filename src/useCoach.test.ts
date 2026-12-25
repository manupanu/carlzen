// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCoach, type UseCoachProps } from './useCoach';
import { START_FEN } from './sessions';
import type { PositionInsights } from './chessInsights';

vi.mock('./ai', () => ({
  getCoachFeedback: vi.fn(async (_payload, onChunk: (text: string) => void) => {
    onChunk('Strong center control.');
  }),
}));

import { getCoachFeedback } from './ai';

const AFTER_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

function makeBaseProps(overrides: Partial<UseCoachProps> = {}): UseCoachProps {
  return {
    fen: START_FEN,
    engineDepth: 12,
    engineScore: { cp: 20 },
    evaluation: '+0.20',
    multiPvs: [{ multipv: 1, cp: 20, pv: ['e2e4', 'e7e5'] }],
    moveHistory: [],
    isSharingScreen: false,
    isOnline: true,
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem('carlzen_ai_coach', 'true');
  vi.mocked(getCoachFeedback).mockReset();
  vi.mocked(getCoachFeedback).mockImplementation(async (_payload, onChunk) => {
    onChunk('Strong center control.');
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useCoach', () => {
  it('cancels pending live-mode timer on abortCoaching and allows re-requesting the same position', async () => {
    const { result } = renderHook(() =>
      useCoach({
        fen: START_FEN,
        engineDepth: 10,
        engineScore: { cp: 20 },
        evaluation: '+0.20',
        multiPvs: [],
        moveHistory: [],
        isSharingScreen: true,
        isOnline: true,
      })
    );

    act(() => {
      result.current.requestCoachingAdvice(START_FEN, 'e4', 'e2e4');
      result.current.abortCoaching();
      vi.advanceTimersByTime(3000);
    });
    expect(getCoachFeedback).not.toHaveBeenCalled();

    await act(async () => {
      result.current.requestCoachingAdvice(START_FEN, 'e4', 'e2e4');
      vi.advanceTimersByTime(2500);
    });
    expect(getCoachFeedback).toHaveBeenCalledTimes(1);
  });

  it('cancels pending timer and clears advice when disabled', () => {
    const { result } = renderHook(() =>
      useCoach({
        fen: START_FEN,
        engineDepth: 10,
        engineScore: { cp: 20 },
        evaluation: '+0.20',
        multiPvs: [],
        moveHistory: [],
        isSharingScreen: true,
        isOnline: true,
      })
    );

    act(() => {
      result.current.requestCoachingAdvice(START_FEN, 'e4', 'e2e4');
      result.current.setAiCoachEnabled(false);
    });
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(getCoachFeedback).not.toHaveBeenCalled();
    expect(result.current.coachAdvice).toBe('');
    expect(result.current.isCoaching).toBe(false);
  });

  it('passes v2 coaching context (level, style, opening, insights with threat) and auto-selects review-move mode', async () => {
    const sampleInsights: PositionInsights = {
      phase: 'middlegame',
      motifs: [
        {
          id: 'fork',
          label: 'Fork on c7',
          category: 'tactic',
          squares: ['b5', 'c7'],
          description: 'Knight forks king and rook.',
        },
      ],
      positionalSummary: ['White controls the open d-file.'],
      hangingPieces: [],
    };

    const { result } = renderHook(() =>
      useCoach(
        makeBaseProps({
          coachLevel: 'beginner',
          coachStyle: 'socratic',
          opening: { eco: 'C50', name: 'Italian Game' },
          insights: sampleInsights,
          threatSan: 'Qxf2#',
          playedMove: 'h3',
          playedReview: { grade: 'blunder', lostPct: 38, bestSan: 'e4' },
        })
      )
    );

    await act(async () => {
      await result.current.fetchCoachingAdvice(START_FEN, 'e4', 'e2e4');
    });

    expect(getCoachFeedback).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(getCoachFeedback).mock.calls[0][0];
    expect(payload).toMatchObject({
      fen: START_FEN,
      move: 'e4',
      moveUci: 'e2e4',
      coachLevel: 'beginner',
      coachStyle: 'socratic',
      mode: 'review-move',
      opening: { eco: 'C50', name: 'Italian Game' },
      insights: {
        phase: 'middlegame',
        motifs: ['Fork on c7'],
        positionalFactors: ['White controls the open d-file.'],
        threat: 'Qxf2#',
      },
      playedMove: 'h3',
      playedGrade: 'blunder',
      lostPct: 38,
    });
    expect(result.current.coachMessages).toHaveLength(1);
    expect(result.current.coachMessages[0]).toMatchObject({
      role: 'assistant',
      content: 'Strong center control.',
      mode: 'review-move',
    });
  });

  it('uses explain mode when playedReview grade is good/best/book', async () => {
    const { result } = renderHook(() =>
      useCoach(
        makeBaseProps({
          playedMove: 'e4',
          playedReview: { grade: 'book', lostPct: 0 },
        })
      )
    );

    await act(async () => {
      await result.current.fetchCoachingAdvice(START_FEN, 'e4', 'e2e4');
    });

    const payload = vi.mocked(getCoachFeedback).mock.calls[0][0];
    expect(payload.mode).toBe('explain');
  });

  it('maintains multi-turn conversation on askFollowUp, clears via clearConversation, and resets on position change', async () => {
    vi.mocked(getCoachFeedback)
      .mockImplementationOnce(async (_payload, onChunk) => {
        onChunk('Play e4 ');
        onChunk('to claim the center.');
      })
      .mockImplementationOnce(async (_payload, onChunk) => {
        onChunk('Because d4 is slightly slower.');
      });

    const { result, rerender } = renderHook((props: UseCoachProps) => useCoach(props), {
      initialProps: makeBaseProps(),
    });

    await act(async () => {
      await result.current.fetchCoachingAdvice(START_FEN, 'e4', 'e2e4');
    });
    expect(result.current.coachAdvice).toBe('Play e4 to claim the center.');
    expect(result.current.coachMessages).toHaveLength(1);

    // Ignore empty questions
    act(() => {
      result.current.askFollowUp('   ');
    });
    expect(getCoachFeedback).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.askFollowUp('Why not d4?');
      await Promise.resolve();
    });

    expect(getCoachFeedback).toHaveBeenCalledTimes(2);
    const followUpPayload = vi.mocked(getCoachFeedback).mock.calls[1][0];
    expect(followUpPayload.mode).toBe('followup');
    expect(followUpPayload.question).toBe('Why not d4?');
    expect(followUpPayload.conversation).toEqual([
      { role: 'assistant', content: 'Play e4 to claim the center.' },
    ]);

    expect(result.current.coachMessages).toHaveLength(3);
    expect(result.current.coachMessages[1]).toMatchObject({
      role: 'user',
      content: 'Why not d4?',
      mode: 'followup',
    });
    expect(result.current.coachMessages[2]).toMatchObject({
      role: 'assistant',
      content: 'Because d4 is slightly slower.',
      mode: 'followup',
    });

    // Position change resets conversation immediately and stays cleared even when returning to START_FEN
    await act(async () => {
      rerender(makeBaseProps({ fen: AFTER_E4_FEN }));
    });
    expect(result.current.coachMessages).toEqual([]);

    await act(async () => {
      rerender(makeBaseProps({ fen: START_FEN }));
    });
    expect(result.current.coachMessages).toEqual([]);

    // clearConversation resets messages and advice
    await act(async () => {
      result.current.askFollowUp('What is the plan?');
      await Promise.resolve();
    });
    expect(result.current.coachMessages.length).toBeGreaterThan(0);

    act(() => {
      result.current.clearConversation();
    });
    expect(result.current.coachMessages).toEqual([]);
    expect(result.current.coachAdvice).toBe('');
  });

  it('requestHint works even when aiCoachEnabled is false', async () => {
    localStorage.setItem('carlzen_ai_coach', 'false');
    vi.mocked(getCoachFeedback).mockImplementation(async (_payload, onChunk) => {
      onChunk('Look at central pawn breaks.');
    });

    const { result } = renderHook(() => useCoach(makeBaseProps()));
    expect(result.current.aiCoachEnabled).toBe(false);

    // Auto request should be skipped while disabled
    act(() => {
      result.current.requestCoachingAdvice(START_FEN, 'e4', 'e2e4');
    });
    expect(getCoachFeedback).not.toHaveBeenCalled();

    // Explicit hint request MUST still run!
    await act(async () => {
      result.current.requestHint(2);
      await Promise.resolve();
    });

    expect(getCoachFeedback).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(getCoachFeedback).mock.calls[0][0];
    expect(payload).toMatchObject({
      fen: START_FEN,
      move: 'e4',
      moveUci: 'e2e4',
      mode: 'hint',
      hintTier: 2,
    });
    expect(result.current.coachAdvice).toBe('Look at central pawn breaks.');
    expect(result.current.coachMessages).toHaveLength(1);
    expect(result.current.coachMessages[0]).toMatchObject({
      role: 'assistant',
      content: 'Look at central pawn breaks.',
      mode: 'hint',
    });
  });

  it('handles offline follow-ups and missing engine moves gracefully', async () => {
    const { result: offlineHook } = renderHook(() =>
      useCoach(makeBaseProps({ isOnline: false }))
    );

    await act(async () => {
      offlineHook.current.askFollowUp('What should I play?');
      await Promise.resolve();
    });
    expect(getCoachFeedback).not.toHaveBeenCalled();
    expect(offlineHook.current.coachAdvice).toMatch(/unavailable offline/i);

    const { result: noEngineHook } = renderHook(() =>
      useCoach(makeBaseProps({ multiPvs: [] }))
    );

    await act(async () => {
      noEngineHook.current.requestHint(1);
      await Promise.resolve();
    });
    expect(getCoachFeedback).not.toHaveBeenCalled();
    expect(noEngineHook.current.coachAdvice).toMatch(/waiting for stockfish/i);
  });

  it('clears coachAdvice on fen change, clears stale coachAdvice while follow-up streams, and handles disable/immediate-hint cleanly', async () => {
    let resolveFollowUp!: () => void;
    let sendFollowUpChunk!: (text: string) => void;

    vi.mocked(getCoachFeedback)
      .mockImplementationOnce(async (_payload, onChunk) => {
        onChunk('Initial advice for start position.');
      })
      .mockImplementationOnce(async (_payload, onChunk) => {
        sendFollowUpChunk = onChunk;
        await new Promise<void>((resolve) => {
          resolveFollowUp = resolve;
        });
      });

    const { result, rerender } = renderHook((props: UseCoachProps) => useCoach(props), {
      initialProps: makeBaseProps(),
    });

    await act(async () => {
      await result.current.fetchCoachingAdvice(START_FEN, 'e4', 'e2e4');
    });
    expect(result.current.coachAdvice).toBe('Initial advice for start position.');
    expect(result.current.coachMessages).toHaveLength(1);

    // 1. Starting a follow-up clears stale coachAdvice immediately before chunk 1 arrives
    act(() => {
      result.current.askFollowUp('What about d4?');
    });
    expect(result.current.isCoaching).toBe(true);
    expect(result.current.coachAdvice).toBe('');

    await act(async () => {
      sendFollowUpChunk('d4 is also solid.');
      resolveFollowUp();
      await Promise.resolve();
    });
    expect(result.current.coachAdvice).toBe('d4 is also solid.');
    expect(result.current.isCoaching).toBe(false);

    // 2. Changing fen clears BOTH coachAdvice and coachMessages immediately
    await act(async () => {
      rerender(makeBaseProps({ fen: AFTER_E4_FEN }));
    });
    expect(result.current.coachAdvice).toBe('');
    expect(result.current.coachMessages).toEqual([]);

    // 3. Disabling aiCoachEnabled (true -> false) clears both coachAdvice and coachMessages
    vi.mocked(getCoachFeedback).mockImplementationOnce(async (_payload, onChunk) => {
      onChunk('Play e5 to contest the center.');
    });
    await act(async () => {
      await result.current.fetchCoachingAdvice(AFTER_E4_FEN, 'e5', 'e7e5');
    });
    expect(result.current.coachMessages).toHaveLength(1);
    expect(result.current.coachAdvice).toBe('Play e5 to contest the center.');

    act(() => {
      result.current.setAiCoachEnabled(false);
    });
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(result.current.coachAdvice).toBe('');
    expect(result.current.coachMessages).toEqual([]);

    // 4. On fresh mount with aiCoachEnabled=false, immediate requestHint is NOT wiped by mount effect
    localStorage.setItem('carlzen_ai_coach', 'false');
    vi.mocked(getCoachFeedback).mockImplementationOnce(async (_payload, onChunk) => {
      onChunk('Focus on central control.');
    });
    const { result: disabledMount } = renderHook(() => useCoach(makeBaseProps()));
    await act(async () => {
      disabledMount.current.requestHint(1);
      vi.advanceTimersByTime(20);
      await Promise.resolve();
    });
    expect(disabledMount.current.coachAdvice).toBe('Focus on central control.');
    expect(disabledMount.current.coachMessages).toHaveLength(1);
  });
});
