import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildNullMoveFen, Engine, parseEloOption, type EngineMessage } from './engine';

/** A fake Stockfish worker; `hang` makes it ignore `go`, `ignoreStop` makes it ignore `stop`. */
class FakeWorker {
  static all: FakeWorker[] = [];
  static hang = false;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];
  terminated = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  say(line: string) {
    this.onmessage?.({ data: line });
  }
  postMessage(cmd: string) {
    this.sent.push(cmd);
    if (cmd === 'uci') {
      this.say('option name UCI_Elo type spin default 1320 min 1320 max 3190');
      this.say('uciok');
    } else if (cmd.startsWith('go') && !FakeWorker.hang) {
      this.say('info depth 10 multipv 1 score cp 20 pv e2e4');
      this.say('bestmove e2e4');
    }
  }
  terminate() {
    this.terminated = true;
  }
}

let messages: EngineMessage[];
const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const make = () => new Engine((m) => messages.push(m));
const best = () => messages.filter((m) => m.type === 'bestmove');

beforeEach(() => {
  vi.useFakeTimers();
  FakeWorker.all = [];
  FakeWorker.hang = false;
  messages = [];
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
});
afterEach(() => vi.useRealTimers());

describe('parseEloOption', () => {
  it('reads the UCI_Elo range', () => {
    expect(parseEloOption('option name UCI_Elo type spin default 1320 min 1320 max 3190')).toEqual({
      min: 1320,
      max: 3190,
    });
  });
  it('ignores other options', () => {
    expect(parseEloOption('option name Hash type spin default 16 min 1 max 33554432')).toBeNull();
  });
});

describe('buildNullMoveFen', () => {
  it('flips side to move from white to black in a normal position', () => {
    expect(buildNullMoveFen(FEN)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1');
  });

  it('flips side to move and clears the en-passant square', () => {
    const withEp = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3';
    expect(buildNullMoveFen(withEp)).toBe('rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3');

    const blackWithEp = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
    expect(buildNullMoveFen(blackWithEp)).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1');
  });

  it('returns null when the side to move is in check', () => {
    const blackInCheck = '4k3/8/8/8/8/8/4R3/4K3 b - - 0 1';
    const whiteInCheck = '4k3/4r3/8/8/8/8/8/4K3 w - - 0 1';
    expect(buildNullMoveFen(blackInCheck)).toBeNull();
    expect(buildNullMoveFen(whiteInCheck)).toBeNull();
  });

  it('returns null for checkmate, stalemate, or flipped stalemate', () => {
    const foolsMate = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    const stalemate = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
    const flippedStalemate = '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1';
    expect(buildNullMoveFen(foolsMate)).toBeNull();
    expect(buildNullMoveFen(stalemate)).toBeNull();
    expect(buildNullMoveFen(flippedStalemate)).toBeNull();
  });

  it('returns null for invalid or empty FEN strings', () => {
    expect(buildNullMoveFen('')).toBeNull();
    expect(buildNullMoveFen('not a valid fen')).toBeNull();
    expect(buildNullMoveFen('8/8/8/8/8/8/8/8 w - - 0 1')).toBeNull();
  });
});

describe('Engine', () => {
  it('analyses and reports the best move, with White-relative scores', () => {
    const engine = make();
    engine.evaluatePosition(FEN, 10);
    expect(best()).toEqual([{ type: 'bestmove', data: 'e2e4', searchId: 1 }]);
    expect(messages.some((m) => m.type === 'eval')).toBe(true);
    expect(engine.eloRange).toEqual({ min: 1320, max: 3190 });
  });

  it('sends MultiPV option only when it changes and resets tracked MultiPV on restart', () => {
    const engine = make();
    const worker1 = FakeWorker.all[0];

    // Init sends MultiPV 3 once; default searches do not re-send it
    engine.evaluatePosition(FEN, 10);
    engine.evaluatePosition(FEN, 12, undefined, 3);
    expect(worker1.sent.filter((c) => c.startsWith('setoption name MultiPV'))).toEqual([
      'setoption name MultiPV value 3',
    ]);

    // Switching to MultiPV 1 sends once; repeating MultiPV 1 does not resend
    engine.evaluatePosition(FEN, 8, undefined, 1);
    engine.evaluatePosition(FEN, 8, undefined, 1);
    expect(worker1.sent.filter((c) => c.startsWith('setoption name MultiPV'))).toEqual([
      'setoption name MultiPV value 3',
      'setoption name MultiPV value 1',
    ]);

    // Worker crashes while MultiPV was 1; restarted worker resets to 3 so a new MultiPV 1 search re-sends it
    worker1.onerror?.();
    const worker2 = FakeWorker.all[1];
    engine.evaluatePosition(FEN, 8, undefined, 1);
    expect(worker2.sent.filter((c) => c.startsWith('setoption name MultiPV'))).toEqual([
      'setoption name MultiPV value 3',
      'setoption name MultiPV value 1',
    ]);

    // Switching back to 3 sends MultiPV 3 once
    engine.evaluatePosition(FEN, 10, undefined, 3);
    expect(worker2.sent.filter((c) => c.startsWith('setoption name MultiPV'))).toEqual([
      'setoption name MultiPV value 3',
      'setoption name MultiPV value 1',
      'setoption name MultiPV value 3',
    ]);
  });

  it('preserves multiPv when retrying an interrupted search after restart', () => {
    const engine = make();
    FakeWorker.hang = true;
    engine.evaluatePosition(FEN, 10, 7, 1);
    FakeWorker.hang = false;
    vi.advanceTimersByTime(31000);

    const worker2 = FakeWorker.all[1];
    expect(worker2.sent.filter((c) => c.startsWith('setoption name MultiPV'))).toEqual([
      'setoption name MultiPV value 3',
      'setoption name MultiPV value 1',
    ]);
    expect(best().at(-1)).toEqual({ type: 'bestmove', data: 'e2e4', searchId: 7 });
  });

  it('supports sequential searches from bestmove callback without cross-contamination', () => {
    FakeWorker.hang = true;
    const nullFen = buildNullMoveFen(FEN)!;
    const seen: EngineMessage[] = [];
    const engine = new Engine((msg) => {
      seen.push(msg);
      if (msg.type === 'bestmove' && msg.searchId === 10) {
        engine.evaluatePosition(nullFen, 8, 11, 1);
      }
    });

    const worker = FakeWorker.all[0];
    engine.evaluatePosition(FEN, 12, 10, 3);
    worker.say('info depth 12 multipv 1 score cp 35 pv e2e4');
    worker.say('bestmove e2e4');

    // Threat search on nullFen (Black to move) should now be running with MultiPV 1
    expect(worker.sent.at(-3)).toBe('setoption name MultiPV value 1');
    expect(worker.sent.at(-2)).toBe(`position fen ${nullFen}`);
    expect(worker.sent.at(-1)).toBe('go depth 8');

    worker.say('info depth 8 multipv 1 score cp 120 pv e7e5');
    worker.say('bestmove e7e5');

    const evals = seen.filter((m): m is Extract<EngineMessage, { type: 'eval' }> => m.type === 'eval');
    const bests = seen.filter((m): m is Extract<EngineMessage, { type: 'bestmove' }> => m.type === 'bestmove');

    expect(evals).toEqual([
      { type: 'eval', searchId: 10, result: { depth: 12, cp: 35, multipv: 1, pv: ['e2e4'] } },
      // Black to move in nullFen: +120 cp for Black is -120 cp from White's perspective
      { type: 'eval', searchId: 11, result: { depth: 8, cp: -120, multipv: 1, pv: ['e7e5'] } },
    ]);
    expect(bests).toEqual([
      { type: 'bestmove', data: 'e2e4', searchId: 10 },
      { type: 'bestmove', data: 'e7e5', searchId: 11 },
    ]);
  });

  it('suppresses stale eval and bestmove callbacks after stop() and transitions cleanly to a queued search', () => {
    FakeWorker.hang = true;
    const engine = make();
    const worker = FakeWorker.all[0];

    engine.evaluatePosition(FEN, 14, 1, 3);
    engine.stop();

    // Stale output arriving after stop() must not be emitted
    worker.say('info depth 10 multipv 1 score cp 50 pv d2d4');
    worker.say('bestmove d2d4');
    expect(messages.filter((m) => m.type === 'eval' || m.type === 'bestmove')).toEqual([]);

    // Now start search 2, interrupt it with search 3 while running
    const nullFen = buildNullMoveFen(FEN)!;
    engine.evaluatePosition(FEN, 14, 2, 3);
    engine.evaluatePosition(nullFen, 8, 3, 1);

    // Stale info and bestmove from search 2 must be ignored, and search 3 must start immediately
    worker.say('info depth 9 multipv 1 score cp 40 pv e2e4');
    worker.say('bestmove e2e4');
    expect(messages.filter((m) => m.type === 'eval' || m.type === 'bestmove')).toEqual([]);

    worker.say('info depth 8 multipv 1 score cp 90 pv d7d5');
    worker.say('bestmove d7d5');
    expect(messages.filter((m) => m.type === 'eval' || m.type === 'bestmove')).toEqual([
      { type: 'eval', searchId: 3, result: { depth: 8, cp: -90, multipv: 1, pv: ['d7d5'] } },
      { type: 'bestmove', data: 'd7d5', searchId: 3 },
    ]);
  });

  it('applies the strength setting, also before the engine is ready and after a restart', () => {
    const engine = make();
    engine.setStrength(1500);
    expect(FakeWorker.all[0].sent).toContain('setoption name UCI_Elo value 1500');
    FakeWorker.all[0].onerror?.();
    expect(FakeWorker.all[1].sent).toContain('setoption name UCI_Elo value 1500');
    engine.setStrength(null);
    expect(FakeWorker.all[1].sent).toContain('setoption name UCI_LimitStrength value false');
  });

  it('restarts a hung engine and finishes the request', () => {
    const engine = make();
    FakeWorker.hang = true;
    engine.evaluatePosition(FEN, 10);
    expect(best()).toEqual([]);
    FakeWorker.hang = false; // the replacement works
    vi.advanceTimersByTime(31000);
    expect(FakeWorker.all).toHaveLength(2);
    expect(FakeWorker.all[0].terminated).toBe(true);
    expect(messages.some((m) => m.type === 'restarted')).toBe(true);
    expect(best()).toHaveLength(1);
  });

  it('restarts when a new request cannot interrupt a stuck search', () => {
    const engine = make();
    FakeWorker.hang = true;
    engine.evaluatePosition(FEN, 10);
    FakeWorker.hang = false;
    engine.evaluatePosition(FEN, 12); // sends stop, which the hung engine ignores
    vi.advanceTimersByTime(5500);
    expect(FakeWorker.all).toHaveLength(2);
    expect(best().at(-1)).toMatchObject({ type: 'bestmove', searchId: 2 });
  });

  it('restarts when the worker crashes', () => {
    make();
    FakeWorker.all[0].onerror?.();
    expect(FakeWorker.all).toHaveLength(2);
  });

  it('does not restart an engine that keeps talking', () => {
    const engine = make();
    FakeWorker.hang = true;
    engine.evaluatePosition(FEN, 20);
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(20000);
      FakeWorker.all[0].say('info depth 15 multipv 1 score cp 10 pv e2e4');
    }
    expect(FakeWorker.all).toHaveLength(1);
  });

  it('clamps UCI_Elo to the reported eloRange', () => {
    const engine = make();
    engine.setStrength(500);
    expect(FakeWorker.all[0].sent).toContain('setoption name UCI_Elo value 1320');
    engine.setStrength(4000);
    expect(FakeWorker.all[0].sent).toContain('setoption name UCI_Elo value 3190');
  });

  it('detaches handlers and refuses restarts or searches after quit', () => {
    const engine = make();
    const worker = FakeWorker.all[0];
    const onError = worker.onerror;
    engine.quit();
    expect(worker.terminated).toBe(true);
    expect(worker.onmessage).toBeNull();
    expect(worker.onerror).toBeNull();
    onError?.();
    engine.evaluatePosition(FEN, 10);
    expect(FakeWorker.all).toHaveLength(1);
  });

  it('terminates the worker and stops restarting after MAX_RESTARTS', () => {
    make();
    for (let i = 0; i < 10; i++) {
      FakeWorker.all.at(-1)?.onerror?.();
    }
    expect(FakeWorker.all).toHaveLength(9);
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true);
  });

  it('parses PV lines with multiple spaces cleanly', () => {
    make();
    FakeWorker.all[0].say('info depth 8 multipv 1 score cp 15 pv  e2e4   e7e5  g1f3');
    const ev = messages.find((m) => m.type === 'eval');
    expect(ev && ev.type === 'eval' ? ev.result.pv : []).toEqual(['e2e4', 'e7e5', 'g1f3']);
  });
});
