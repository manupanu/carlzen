// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { buildNullMoveFen } from './engine';
import { useEngineAnalysis } from './useEngineAnalysis';
import { START_FEN } from './sessions';

class FakeStockfishWorker {
  static all: FakeStockfishWorker[] = [];
  static deferReady = false;
  static manualGo = false;
  static onGo: ((worker: FakeStockfishWorker, cmd: string, lastPositionFen: string) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  lastPositionFen = '';
  terminated = false;

  constructor() {
    FakeStockfishWorker.all.push(this);
  }
  say(line: string) {
    this.onmessage?.({ data: line });
  }
  postMessage(cmd: string) {
    this.sent.push(cmd);
    if (cmd.startsWith('position fen ')) {
      this.lastPositionFen = cmd.slice('position fen '.length);
    }
    if (cmd === 'uci' && !FakeStockfishWorker.deferReady) {
      this.say('option name UCI_Elo type spin default 1320 min 1320 max 3190');
      this.say('uciok');
    } else if (cmd.startsWith('go depth')) {
      if (FakeStockfishWorker.onGo) {
        FakeStockfishWorker.onGo(this, cmd, this.lastPositionFen);
      } else if (!FakeStockfishWorker.manualGo) {
        this.say('info depth 4 multipv 1 score cp 25 pv e2e4 e7e5 g1f3');
        this.say('bestmove e2e4');
      }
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
  FakeStockfishWorker.manualGo = false;
  FakeStockfishWorker.onGo = null;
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

  it('runs quiet threat probe after full search when showThreat is true without blocking idle state', () => {
    FakeStockfishWorker.manualGo = true;
    // White to move; Black threatens Qxf2# if White passes the turn
    const threatPosition = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 4 4';
    const nullMoveFen = buildNullMoveFen(threatPosition)!;
    const onRequestCoaching = vi.fn();
    const onRecordAnalysis = vi.fn();

    const { result } = renderHook(() =>
      useEngineAnalysis({
        fen: threatPosition,
        isGameOver: false,
        isCheckmate: false,
        isStalemate: false,
        turn: 'w',
        showThreat: true,
        onRecordAnalysis,
        onRequestCoaching,
        onStopCoaching: vi.fn(),
      })
    );

    const worker = FakeStockfishWorker.all[0];

    act(() => {
      vi.advanceTimersByTime(200);
    });

    // Preview search at depth 4
    expect(worker.sent.at(-2)).toBe(`position fen ${threatPosition}`);
    expect(worker.sent.at(-1)).toBe('go depth 4');
    expect(result.current.analysisStage).toBe('preview');
    expect(result.current.isAnalyzing).toBe(true);
    expect(result.current.threatUci).toBeNull();

    // Complete preview -> starts full search at depth 18 (still no threat probe)
    act(() => {
      worker.say('info depth 4 multipv 1 score cp 30 pv g1f3');
      worker.say('bestmove g1f3');
    });
    expect(worker.sent.at(-2)).toBe(`position fen ${threatPosition}`);
    expect(worker.sent.at(-1)).toBe('go depth 18');
    expect(result.current.analysisStage).toBe('full');
    expect(result.current.isAnalyzing).toBe(true);
    expect(worker.sent.includes(`position fen ${nullMoveFen}`)).toBe(false);

    // Complete full search -> primary search becomes idle & coaching triggers IMMEDIATELY,
    // while quiet threat probe kicks off at depth min(10, 18) = 10 with MultiPV 1
    act(() => {
      worker.say('info depth 18 multipv 1 score cp 45 pv g1f3 g8f6');
      worker.say('bestmove g1f3');
    });

    expect(result.current.isAnalyzing).toBe(false);
    expect(result.current.analysisStage).toBe('idle');
    expect(result.current.bestMoveUCI).toBe('g1f3');
    expect(result.current.bestMoveSAN).toBe('Nf3');
    expect(result.current.engineScore).toEqual({ cp: 45 });
    expect(onRequestCoaching).toHaveBeenCalledWith(threatPosition, 'Nf3', 'g1f3');
    expect(onRecordAnalysis).toHaveBeenCalledWith(threatPosition, { cp: 45 }, 'g1f3');

    // Threat probe is now in flight on nullMoveFen at depth 10 with MultiPV 1
    expect(worker.sent.at(-3)).toBe('setoption name MultiPV value 1');
    expect(worker.sent.at(-2)).toBe(`position fen ${nullMoveFen}`);
    expect(worker.sent.at(-1)).toBe('go depth 10');

    // Threat eval + bestmove arrive: primary state remains untouched and threat outputs populate
    act(() => {
      // Black to move in nullMoveFen: +320 cp for Black -> -320 cp from White's perspective
      worker.say('info depth 10 multipv 1 score cp 320 pv c5f2');
      worker.say('bestmove c5f2');
    });

    expect(result.current.isAnalyzing).toBe(false);
    expect(result.current.analysisStage).toBe('idle');
    expect(result.current.bestMoveUCI).toBe('g1f3');
    expect(result.current.engineScore).toEqual({ cp: 45 });
    expect(result.current.threatUci).toBe('c5f2');
    expect(result.current.threatSan).toBe('Bxf2+');
    expect(result.current.threatScore).toEqual({ cp: -320 });
  });

  it('caps threat depth to engineDepth when engineDepth < 10 and skips threat when showThreat is false', () => {
    localStorage.setItem('carlzen_engine_depth', '6');
    FakeStockfishWorker.manualGo = true;
    const nullMoveFen = buildNullMoveFen(START_FEN)!;

    const { result, rerender } = renderHook(
      ({ showThreat }) =>
        useEngineAnalysis({
          fen: START_FEN,
          isGameOver: false,
          isCheckmate: false,
          isStalemate: false,
          turn: 'w',
          showThreat,
          onRecordAnalysis: vi.fn(),
          onRequestCoaching: vi.fn(),
          onStopCoaching: vi.fn(),
        }),
      { initialProps: { showThreat: false } }
    );

    const worker = FakeStockfishWorker.all[0];

    act(() => {
      vi.advanceTimersByTime(200);
    });
    // Complete preview (4) and full (6)
    act(() => {
      worker.say('info depth 4 multipv 1 score cp 20 pv e2e4');
      worker.say('bestmove e2e4');
      worker.say('info depth 6 multipv 1 score cp 25 pv e2e4');
      worker.say('bestmove e2e4');
    });

    // No threat probe was launched while showThreat is false
    expect(worker.sent.includes(`position fen ${nullMoveFen}`)).toBe(false);
    expect(worker.sent.filter((c) => c === 'setoption name MultiPV value 1')).toEqual([]);
    expect(result.current.threatUci).toBeNull();

    // Toggling showThreat to true while idle triggers the quiet threat probe at depth 6
    rerender({ showThreat: true });
    expect(worker.sent.at(-3)).toBe('setoption name MultiPV value 1');
    expect(worker.sent.at(-2)).toBe(`position fen ${nullMoveFen}`);
    expect(worker.sent.at(-1)).toBe('go depth 6');
    expect(result.current.isAnalyzing).toBe(false);
    expect(result.current.analysisStage).toBe('idle');

    act(() => {
      worker.say('info depth 6 multipv 1 score cp 50 pv e7e5');
      worker.say('bestmove e7e5');
    });
    expect(result.current.threatUci).toBe('e7e5');
    expect(result.current.threatSan).toBe('e5');
    expect(result.current.threatScore).toEqual({ cp: -50 });

    // Toggling showThreat back to false immediately clears threat outputs
    rerender({ showThreat: false });
    expect(result.current.threatUci).toBeNull();
    expect(result.current.threatSan).toBeNull();
    expect(result.current.threatScore).toBeNull();
  });

  it('skips threat probe when side to move is in check', () => {
    FakeStockfishWorker.manualGo = true;
    const blackInCheck = '4k3/8/8/8/8/8/4R3/4K3 b - - 0 1';

    const { result } = renderHook(() =>
      useEngineAnalysis({
        fen: blackInCheck,
        isGameOver: false,
        isCheckmate: false,
        isStalemate: false,
        turn: 'b',
        showThreat: true,
        onRecordAnalysis: vi.fn(),
        onRequestCoaching: vi.fn(),
        onStopCoaching: vi.fn(),
      })
    );

    const worker = FakeStockfishWorker.all[0];

    act(() => {
      vi.advanceTimersByTime(200);
    });
    act(() => {
      worker.say('info depth 4 multipv 1 score cp -500 pv e8d7');
      worker.say('bestmove e8d7');
      worker.say('info depth 18 multipv 1 score cp -500 pv e8d7');
      worker.say('bestmove e8d7');
    });

    // Only preview + full go commands; no MultiPV 1 threat search
    expect(worker.sent.filter((c) => c.startsWith('go depth'))).toEqual(['go depth 4', 'go depth 18']);
    expect(worker.sent.filter((c) => c === 'setoption name MultiPV value 1')).toEqual([]);
    expect(result.current.threatUci).toBeNull();
    expect(result.current.threatSan).toBeNull();
    expect(result.current.threatScore).toBeNull();
  });

  it('discards stale or illegal threat results on FEN change or invalid bestmove', () => {
    FakeStockfishWorker.manualGo = true;
    const fen1 = START_FEN;
    const fen2 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

    const { result, rerender } = renderHook(
      ({ fen, turn }) =>
        useEngineAnalysis({
          fen,
          isGameOver: false,
          isCheckmate: false,
          isStalemate: false,
          turn,
          showThreat: true,
          onRecordAnalysis: vi.fn(),
          onRequestCoaching: vi.fn(),
          onStopCoaching: vi.fn(),
        }),
      { initialProps: { fen: fen1, turn: 'w' as 'w' | 'b' } }
    );

    const worker = FakeStockfishWorker.all[0];

    act(() => {
      vi.advanceTimersByTime(200);
    });
    act(() => {
      worker.say('info depth 4 multipv 1 score cp 20 pv e2e4');
      worker.say('bestmove e2e4');
      worker.say('info depth 18 multipv 1 score cp 25 pv e2e4');
      worker.say('bestmove e2e4');
    });

    // Threat probe for fen1 is now running; switch to fen2 before threat finishes
    rerender({ fen: fen2, turn: 'b' });
    expect(result.current.threatUci).toBeNull();

    // Stale threat bestmove from fen1 arrives after stop -> must be discarded
    act(() => {
      worker.say('info depth 10 multipv 1 score cp 100 pv e7e5');
      worker.say('bestmove e7e5');
    });
    expect(result.current.threatUci).toBeNull();
    expect(result.current.threatSan).toBeNull();
    expect(result.current.threatScore).toBeNull();

    // Now finish fen2 main search and feed an illegal move for fen2's nullMoveFen (White to move)
    act(() => {
      vi.advanceTimersByTime(200);
    });
    act(() => {
      worker.say('info depth 4 multipv 1 score cp 25 pv e7e5');
      worker.say('bestmove e7e5');
      worker.say('info depth 18 multipv 1 score cp 25 pv e7e5');
      worker.say('bestmove e7e5');
    });

    // Threat search for fen2 (nullMoveFen has White to move) receives Black move e7e5 (illegal)
    act(() => {
      worker.say('info depth 10 multipv 1 score mate 2 pv e7e5');
      worker.say('bestmove e7e5');
    });
    expect(result.current.threatUci).toBeNull();
    expect(result.current.threatSan).toBeNull();
    expect(result.current.threatScore).toBeNull();
  });
});
