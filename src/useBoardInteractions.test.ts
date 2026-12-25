// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { Chess } from 'chess.js';
import { useBoardInteractions } from './useBoardInteractions';
import { START_FEN, createSession } from './sessions';
import type { Session } from './SessionTabs';

describe('useBoardInteractions', () => {
  it('skips malformed/short PV moves when generating arrows', () => {
    const { result } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(START_FEN),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: '',
        multiPvs: [
          { multipv: 1, pv: ['(none)', 'x'] },
          { multipv: 2, pv: ['e2e4', 'e7e5'] },
        ],
        playMode: 'analysis',
        isComputerTurn: false,
        updateActiveSession: vi.fn(),
      })
    );
    expect(result.current.arrows).toEqual([{ startSquare: 'e2', endSquare: 'e4', color: '#3399ff' }]);
  });

  it('lowercases promotion piece in makeMoveUCI and guards stale session.fen', () => {
    const promoFen = '7k/P7/8/8/8/8/8/7K w - - 0 1';
    let session: Session = createSession('Promo', { id: 'p', fen: promoFen });
    const updateActiveSession = vi.fn((updater: (s: Session) => Session) => {
      session = updater(session);
    });

    const { result } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(promoFen),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: '',
        multiPvs: [],
        playMode: 'analysis',
        isComputerTurn: false,
        updateActiveSession,
      })
    );

    act(() => {
      result.current.makeMoveUCI('a7a8N');
    });
    expect(session.undoStack.at(-1)?.san).toBe('a8=N');
  });

  it('blocks drag-and-drop while a promotion modal is open', () => {
    const promoFen = '7k/P7/8/8/8/8/8/7K w - - 0 1';
    const { result } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(promoFen),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: '',
        multiPvs: [],
        playMode: 'analysis',
        isComputerTurn: false,
        updateActiveSession: vi.fn(),
      })
    );

    act(() => {
      result.current.setPendingPromotion({ from: 'a7', to: 'a8' });
    });

    let dropped = true;
    act(() => {
      dropped = result.current.onDrop({ sourceSquare: 'h1', targetSquare: 'g1' });
    });
    expect(dropped).toBe(false);
  });

  it('suppresses engine & threat arrows when hideEngineArrows is true, but still renders amber hintArrowUci', () => {
    const { result: hiddenOnly } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(START_FEN),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: 'e2e4',
        multiPvs: [
          { multipv: 1, pv: ['e2e4', 'e7e5'] },
          { multipv: 2, pv: ['d2d4', 'd7d5'] },
        ],
        playMode: 'play-white',
        isComputerTurn: false,
        updateActiveSession: vi.fn(),
        hideEngineArrows: true,
        showThreat: true,
        threatUci: 'e7e5',
      })
    );
    expect(hiddenOnly.current.arrows).toEqual([]);

    const { result: withHint } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(START_FEN),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: 'e2e4',
        multiPvs: [{ multipv: 1, pv: ['e2e4', 'e7e5'] }],
        playMode: 'play-white',
        isComputerTurn: false,
        updateActiveSession: vi.fn(),
        hideEngineArrows: true,
        hintArrowUci: 'g1f3',
      })
    );
    expect(withHint.current.arrows).toEqual([
      { startSquare: 'g1', endSquare: 'f3', color: 'rgba(245, 158, 11, 0.9)' },
    ]);
  });

  it('renders crimson threat arrow when showThreat is enabled and !hideEngineArrows', () => {
    const { result: threatOn } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(START_FEN),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: 'e2e4',
        multiPvs: [
          { multipv: 1, pv: ['e2e4', 'e7e5'] },
          { multipv: 2, pv: ['d2d4', 'd7d5'] },
        ],
        playMode: 'analysis',
        isComputerTurn: false,
        updateActiveSession: vi.fn(),
        showThreat: true,
        threatUci: 'd8h4',
      })
    );

    expect(threatOn.current.arrows).toEqual([
      { startSquare: 'e2', endSquare: 'e4', color: '#33cc33' },
      { startSquare: 'd2', endSquare: 'd4', color: '#3399ff' },
      { startSquare: 'd8', endSquare: 'h4', color: 'rgba(239, 68, 68, 0.85)' },
    ]);

    const { result: threatOff } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(START_FEN),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: 'e2e4',
        multiPvs: [{ multipv: 1, pv: ['e2e4', 'e7e5'] }],
        playMode: 'analysis',
        isComputerTurn: false,
        updateActiveSession: vi.fn(),
        showThreat: false,
        threatUci: 'd8h4',
      })
    );

    expect(threatOff.current.arrows).toEqual([
      { startSquare: 'e2', endSquare: 'e4', color: '#33cc33' },
    ]);
  });

  it('applies Zen accent highlights for valid highlightedSquares', () => {
    const { result } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(START_FEN),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: '',
        multiPvs: [],
        playMode: 'analysis',
        isComputerTurn: false,
        updateActiveSession: vi.fn(),
        highlightedSquares: ['b5', 'c7', 'invalid'],
      })
    );

    expect(result.current.squareStyles.b5).toMatchObject({
      backgroundColor: 'rgba(91, 141, 239, 0.38)',
    });
    expect(result.current.squareStyles.c7).toMatchObject({
      backgroundColor: 'rgba(91, 141, 239, 0.38)',
    });
    expect(result.current.squareStyles.invalid).toBeUndefined();
  });

  it('invokes onMovePlayed with move metadata for normal moves, captures, castles, promotions, and checkmates', () => {
    const onMovePlayed = vi.fn();

    // 1. Castling
    const castleFen = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
    let session = createSession('Castle', { id: 'c1', fen: castleFen });
    const updateActiveSession = vi.fn((updater: (s: Session) => Session) => {
      session = updater(session);
    });

    const { result: castleHook } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(castleFen),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: '',
        multiPvs: [],
        playMode: 'analysis',
        isComputerTurn: false,
        updateActiveSession,
        onMovePlayed,
      })
    );

    act(() => {
      castleHook.current.executeMove('e1', 'g1');
    });
    expect(onMovePlayed).toHaveBeenLastCalledWith({
      san: 'O-O',
      uci: 'e1g1',
      captured: false,
      isCheck: false,
      isCastle: true,
      isPromotion: false,
      isGameOver: false,
    });

    // 2. Promotion + Checkmate (White King on e7 supports f8=Q#)
    const matePromoFen = '6k1/4KPpp/8/8/8/8/8/8 w - - 0 1';
    let mateSession = createSession('MatePromo', { id: 'm1', fen: matePromoFen });
    const { result: mateHook } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(matePromoFen),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: '',
        multiPvs: [],
        playMode: 'analysis',
        isComputerTurn: false,
        updateActiveSession: (updater) => {
          mateSession = updater(mateSession);
        },
        onMovePlayed,
      })
    );

    act(() => {
      mateHook.current.executeMove('f7', 'f8', 'q');
    });
    expect(onMovePlayed).toHaveBeenLastCalledWith({
      san: 'f8=Q#',
      uci: 'f7f8q',
      captured: false,
      isCheck: true,
      isCastle: false,
      isPromotion: true,
      isGameOver: true,
    });

    // 3. Capture check
    const capFen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const { result: capHook } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(capFen),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: '',
        multiPvs: [],
        playMode: 'analysis',
        isComputerTurn: false,
        updateActiveSession: vi.fn(),
        onMovePlayed,
      })
    );
    act(() => {
      capHook.current.executeMove('h5', 'f7');
    });
    expect(onMovePlayed).toHaveBeenLastCalledWith({
      san: 'Qxf7#',
      uci: 'h5f7',
      captured: true,
      isCheck: true,
      isCastle: false,
      isPromotion: false,
      isGameOver: true,
    });
  });

  it('intercepts board moves for Drill mode without mutating session when interceptMove returns true', () => {
    const updateActiveSession = vi.fn();
    const onMovePlayed = vi.fn();
    const interceptMove = vi.fn(() => true);

    const { result } = renderHook(() =>
      useBoardInteractions({
        game: new Chess(START_FEN),
        lastMove: null,
        undoStack: [],
        bestMoveUCI: '',
        multiPvs: [],
        playMode: 'analysis',
        isComputerTurn: false,
        updateActiveSession,
        onMovePlayed,
        interceptMove,
      })
    );

    let dropHandled = false;
    act(() => {
      dropHandled = result.current.onDrop({ sourceSquare: 'e2', targetSquare: 'e4' });
    });

    expect(dropHandled).toBe(true);
    expect(interceptMove).toHaveBeenCalledWith('e2e4', 'e4');
    expect(updateActiveSession).not.toHaveBeenCalled();
    expect(onMovePlayed).not.toHaveBeenCalled();

    // When interceptMove returns false, normal session update proceeds
    interceptMove.mockReturnValueOnce(false);
    act(() => {
      result.current.onDrop({ sourceSquare: 'e2', targetSquare: 'e4' });
    });
    expect(updateActiveSession).toHaveBeenCalledTimes(1);
    expect(onMovePlayed).toHaveBeenCalledTimes(1);
  });
});
