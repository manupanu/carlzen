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
});
