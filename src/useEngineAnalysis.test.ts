// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useEngineAnalysis } from './useEngineAnalysis';
import { START_FEN } from './sessions';

class FakeStockfishWorker {
  static all: FakeStockfishWorker[] = [];
  static deferReady = false;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  terminated = false;

  constructor() {
    FakeStockfishWorker.all.push(this);
  }
  say(line: string) {
    this.onmessage?.({ data: line });
  }
  postMessage(cmd: string) {
    this.sent.push(cmd);
    if (cmd === 'uci' && !FakeStockfishWorker.deferReady) {
      this.say('option name UCI_Elo type spin default 1320 min 1320 max 3190');
      this.say('uciok');
    } else if (cmd.startsWith('go depth')) {
      this.say('info depth 4 multipv 1 score cp 25 pv e2e4 e7e5 g1f3');
      this.say('bestmove e2e4');
    }
  }
  terminate() {
    this.terminated = true;
  }
}

const originalWorker = (globalThis as { Worker?: unknown }).Worker;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  FakeStockfishWorker.all = [];
  FakeStockfishWorker.deferReady = false;
  (globalThis as { Worker?: unknown }).Worker = FakeStockfishWorker;
});

afterEach(() => {
  vi.useRealTimers();
  (globalThis as { Worker?: unknown }).Worker = originalWorker;
});

describe('useEngineAnalysis', () => {
  it('starts analysis after delayed uciok readiness and converts full PV lines to SAN', () => {
    FakeStockfishWorker.deferReady = true;
    const { result } = renderHook(() =>
      useEngineAnalysis({
        fen: START_FEN,
        isGameOver: false,
        isCheckmate: false,
        isStalemate: false,
        turn: 'w',
        onRecordAnalysis: vi.fn(),
        onRequestCoaching: vi.fn(),
        onStopCoaching: vi.fn(),
      })
    );

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(FakeStockfishWorker.all[0].sent.some((c) => c.startsWith('go depth'))).toBe(false);

    act(() => {
      FakeStockfishWorker.all[0].say('option name UCI_Elo type spin default 1320 min 1320 max 3190');
      FakeStockfishWorker.all[0].say('uciok');
    });
    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(result.current.isEngineReady).toBe(true);
    expect(result.current.bestMoveUCI).toBe('e2e4');
    expect(result.current.engineLines[0]?.sanMoves).toEqual(['e4', 'e5', 'Nf3']);
  });

  it('masks stale bestmove and engineLines immediately when fen changes and clears on game over', () => {
    const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const { result, rerender } = renderHook(
      ({ fen, isGameOver, isCheckmate }) =>
        useEngineAnalysis({
          fen,
          isGameOver,
          isCheckmate,
          isStalemate: false,
          turn: 'b',
          onRecordAnalysis: vi.fn(),
          onRequestCoaching: vi.fn(),
          onStopCoaching: vi.fn(),
        }),
      { initialProps: { fen: START_FEN, isGameOver: false, isCheckmate: false } }
    );

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current.bestMoveUCI).toBe('e2e4');
    expect(result.current.engineLines.length).toBeGreaterThan(0);

    // Move to new FEN before debounce fires
    rerender({ fen: afterE4, isGameOver: false, isCheckmate: false });
    expect(result.current.bestMoveUCI).toBe('');
    expect(result.current.engineLines).toEqual([]);

    // Game over clears lines and score
    rerender({ fen: afterE4, isGameOver: true, isCheckmate: true });
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(result.current.engineLines).toEqual([]);
    expect(result.current.engineScore).toBeNull();
    expect(result.current.evaluation).toContain('Checkmate');
  });

  it('re-analyzes when engineDepth changes', () => {
    const { result } = renderHook(() =>
      useEngineAnalysis({
        fen: START_FEN,
        isGameOver: false,
        isCheckmate: false,
        isStalemate: false,
        turn: 'w',
        onRecordAnalysis: vi.fn(),
        onRequestCoaching: vi.fn(),
        onStopCoaching: vi.fn(),
      })
    );

    act(() => {
      vi.advanceTimersByTime(200);
    });
    const goCountBefore = FakeStockfishWorker.all[0].sent.filter((c) => c.startsWith('go depth')).length;
    expect(goCountBefore).toBeGreaterThanOrEqual(1);

    act(() => {
      result.current.setEngineDepth(12);
    });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    const goCountAfter = FakeStockfishWorker.all[0].sent.filter((c) => c.startsWith('go depth')).length;
    expect(goCountAfter).toBeGreaterThan(goCountBefore);
  });
});
