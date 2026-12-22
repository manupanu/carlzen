// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCoach } from './useCoach';
import { START_FEN } from './sessions';

vi.mock('./ai', () => ({
  getCoachFeedback: vi.fn(async (_payload, onChunk: (text: string) => void) => {
    onChunk('Strong center control.');
  }),
}));

import { getCoachFeedback } from './ai';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem('carlzen_ai_coach', 'true');
  vi.mocked(getCoachFeedback).mockClear();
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
});
