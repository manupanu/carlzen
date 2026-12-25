import { Chess } from 'chess.js';

export interface EvalResult {
  depth?: number; // current search depth reported by Stockfish
  cp?: number; // centipawns (absolute, from white's perspective)
  mate?: number; // positive = white mates, negative = black mates
  multipv?: number; // which PV line this is
  pv?: string[]; // array of moves in UCI format
}

export type EngineMessage =
  | { type: 'ready' }
  | { type: 'restarted' }
  | { type: 'bestmove'; data: string; searchId: number }
  | { type: 'eval'; result: EvalResult; searchId: number };

export interface EloRange {
  min: number;
  max: number;
}

/** Parses `option name UCI_Elo type spin default … min … max …`. */
export function parseEloOption(line: string): EloRange | null {
  if (!/^option name UCI_Elo /.test(line)) return null;
  const min = /\bmin (\d+)/.exec(line);
  const max = /\bmax (\d+)/.exec(line);
  return min && max ? { min: Number(min[1]), max: Number(max[1]) } : null;
}

/**
 * Builds a legal null-move FEN by flipping the side to move and clearing the en-passant square.
 * Returns `null` if `fen` is invalid, the game is over, the side to move is currently in check,
 * or the flipped position is not a legal playable chess position.
 */
export function buildNullMoveFen(fen: string): string | null {
  if (typeof fen !== 'string' || !fen.trim()) return null;

  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  if (chess.isGameOver() || chess.inCheck()) {
    return null;
  }

  const parts = chess.fen().split(' ');
  if (parts.length !== 6) {
    return null;
  }

  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';

  const candidate = parts.join(' ');
  try {
    const flipped = new Chess(candidate);
    if (flipped.isGameOver()) {
      return null;
    }
    return flipped.fen();
  } catch {
    return null;
  }
}

/** A search that prints nothing for this long is considered hung. */
const SILENCE_MS = 30000;
/** After `stop`, the engine must answer with `bestmove` within this time. */
const STOP_GRACE_MS = 5000;
const MAX_RESTARTS = 8;
const DEFAULT_MULTI_PV = 3;

interface SearchRequest {
  fen: string;
  depth: number;
  searchId: number;
  multiPv: number;
}

export class Engine {
  private stockfish!: Worker;
  private onMessage: (msg: EngineMessage) => void;
  private isReady = false;
  private isSearching = false;
  private isStopping = false;
  private pendingGo: SearchRequest | null = null;
  private currentFen = '';
  private currentMultiPv: number | null = null;
  private activeSearchId = 0;
  private nextSearchId = 1;
  /** The request that was running (or queued) last, re-issued after a restart if it never finished. */
  private lastRequest: SearchRequest | null = null;
  private lastRequestDone = true;
  private elo: number | null = null;
  private watchdog: ReturnType<typeof setTimeout> | undefined;
  private restarts = 0;
  private disposed = false;
  private workerUrl: string;
  /** Range the engine accepts for `UCI_Elo`, read from its option list. */
  public eloRange: EloRange = { min: 1320, max: 3190 };

  constructor(onMessage: (msg: EngineMessage) => void) {
    this.onMessage = onMessage;
    const wasmSupported =
      typeof WebAssembly === 'object' &&
      WebAssembly.validate(Uint8Array.of(0x0, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00));
    this.workerUrl = wasmSupported ? '/stockfish-19-lite-single.js' : '/stockfish-19-asm.js';
    this.spawn();
  }

  private spawn() {
    if (this.disposed) return;
    this.isReady = false;
    this.isStopping = false;
    this.currentMultiPv = null;
    this.stockfish = new Worker(this.workerUrl);
    this.stockfish.onmessage = (event) => this.handleLine(event.data);
    this.stockfish.onerror = () => this.restart();
    this.stockfish.postMessage('uci');
  }

  private startSearch(request: SearchRequest) {
    if (this.currentMultiPv !== request.multiPv) {
      this.stockfish.postMessage(`setoption name MultiPV value ${request.multiPv}`);
      this.currentMultiPv = request.multiPv;
    }
    this.isSearching = true;
    this.isStopping = false;
    this.currentFen = request.fen;
    this.activeSearchId = request.searchId;
    this.arm(SILENCE_MS);
    this.stockfish.postMessage(`position fen ${request.fen}`);
    this.stockfish.postMessage(`go depth ${request.depth}`);
  }

  private handleLine(line: unknown) {
    if (this.disposed || typeof line !== 'string') return;
    // any output means the engine is alive: push the hang deadline back
    if (this.isSearching) this.arm(SILENCE_MS);

    const elo = parseEloOption(line);
    if (elo) {
      this.eloRange = elo;
      return;
    }

    if (line === 'uciok') {
      this.currentMultiPv = DEFAULT_MULTI_PV;
      this.stockfish.postMessage(`setoption name MultiPV value ${DEFAULT_MULTI_PV}`);
      this.applyStrength();
      this.isReady = true;
      const restarted = this.restarts > 0;
      this.onMessage({ type: 'ready' });
      if (restarted) {
        this.onMessage({ type: 'restarted' });
        // carry on with the search that was lost
        if (this.lastRequest && !this.lastRequestDone) {
          const { fen, depth, searchId, multiPv } = this.lastRequest;
          this.evaluatePosition(fen, depth, searchId, multiPv);
        }
      }
    } else if (line.startsWith('bestmove')) {
      const wasStopping = this.isStopping;
      this.isSearching = false;
      this.isStopping = false;
      clearTimeout(this.watchdog);
      this.restarts = 0;
      const match = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/);

      if (this.pendingGo) {
        const next = this.pendingGo;
        this.pendingGo = null;
        this.startSearch(next);
      } else {
        this.lastRequestDone = true;
        if (!wasStopping && match) {
          this.onMessage({ type: 'bestmove', data: match[1], searchId: this.activeSearchId });
        }
      }
    } else if (line.startsWith('info depth')) {
      // If we are stopping or have a pending go, ignore stale evals
      if (this.pendingGo || this.isStopping) return;

      const depthMatch = line.match(/info depth (\d+)/);
      const scoreMatch = line.match(/score (cp|mate) (-?\d+)/);
      if (scoreMatch) {
        const type = scoreMatch[1];
        const val = parseInt(scoreMatch[2], 10);
        const isBlackToMove = this.currentFen.split(' ')[1] === 'b';
        const absoluteScore = isBlackToMove ? -val : val;

        const multipvMatch = line.match(/multipv (\d+)/);
        const multipv = multipvMatch ? parseInt(multipvMatch[1], 10) : 1;

        const pvMatch = line.match(/\bpv\s+(.*)$/);
        const pv = pvMatch ? pvMatch[1].trim().split(/\s+/).filter(Boolean) : [];

        const result: EvalResult = { multipv, pv };
        if (depthMatch) result.depth = parseInt(depthMatch[1], 10);
        if (type === 'cp') result.cp = absoluteScore;
        else result.mate = absoluteScore;

        this.onMessage({ type: 'eval', result, searchId: this.activeSearchId });
      }
    }
  }

  private arm(ms: number) {
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.restart(), ms);
  }

  /** Replace a hung or crashed worker; the last unfinished request is re-issued once the new one is ready. */
  private restart() {
    clearTimeout(this.watchdog);
    if (this.disposed) return;
    this.stockfish.onmessage = null;
    this.stockfish.onerror = null;
    this.stockfish.terminate();
    this.isSearching = false;
    this.isStopping = false;
    this.pendingGo = null;
    this.currentMultiPv = null;
    if (this.restarts >= MAX_RESTARTS) {
      this.isReady = false;
      this.lastRequestDone = true;
      return;
    }
    this.restarts++;
    this.spawn();
  }

  private applyStrength() {
    if (this.elo === null) {
      this.stockfish.postMessage('setoption name UCI_LimitStrength value false');
    } else {
      const clampedElo = Math.max(this.eloRange.min, Math.min(this.eloRange.max, Math.round(this.elo)));
      this.stockfish.postMessage('setoption name UCI_LimitStrength value true');
      this.stockfish.postMessage(`setoption name UCI_Elo value ${clampedElo}`);
    }
  }

  /**
   * Limits the strength of the move the engine picks (`bestmove`) to a playing strength; `null` means full
   * strength. The analysis lines are not weakened.
   */
  public setStrength(elo: number | null) {
    this.elo = elo;
    if (!this.disposed && this.isReady) this.applyStrength();
  }

  public evaluatePosition(
    fen: string,
    depth: number = 18,
    searchId?: number,
    multiPv: number = DEFAULT_MULTI_PV
  ) {
    if (this.disposed || !this.isReady) return;

    const resolvedSearchId = searchId ?? this.nextSearchId++;
    if (resolvedSearchId >= this.nextSearchId) {
      this.nextSearchId = resolvedSearchId + 1;
    }
    const resolvedMultiPv =
      Number.isFinite(multiPv) && multiPv >= 1 ? Math.floor(multiPv) : DEFAULT_MULTI_PV;
    const request: SearchRequest = {
      fen,
      depth,
      searchId: resolvedSearchId,
      multiPv: resolvedMultiPv,
    };
    this.lastRequest = request;
    this.lastRequestDone = false;

    if (this.isSearching) {
      this.pendingGo = request;
      if (!this.isStopping) {
        this.isStopping = true;
        this.stockfish.postMessage('stop');
      }
      this.arm(STOP_GRACE_MS);
      return resolvedSearchId;
    }

    this.startSearch(request);
    return resolvedSearchId;
  }

  public stop() {
    if (this.disposed) return;
    if (this.isSearching) {
      this.pendingGo = null; // Drop any queued evaluation
      this.lastRequestDone = true;
      if (!this.isStopping) {
        this.isStopping = true;
        this.stockfish.postMessage('stop');
      }
      this.arm(STOP_GRACE_MS);
    }
  }

  public quit() {
    this.disposed = true;
    this.isReady = false;
    this.isSearching = false;
    this.isStopping = false;
    this.pendingGo = null;
    this.currentMultiPv = null;
    this.lastRequestDone = true;
    clearTimeout(this.watchdog);
    this.stockfish.onmessage = null;
    this.stockfish.onerror = null;
    this.stockfish.postMessage('quit');
    this.stockfish.terminate();
  }
}
