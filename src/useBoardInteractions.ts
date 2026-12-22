import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { Chess, type Square } from 'chess.js';
import type { Session, HistEntry } from './SessionTabs';
import type { MultiPvLine } from './sessions';
import type { PlayMode } from './BoardControls';

const UCI_MOVE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/i;

interface UseBoardInteractionsProps {
  game: Chess;
  lastMove: { from: string; to: string } | null;
  undoStack: HistEntry[];
  bestMoveUCI: string;
  multiPvs: MultiPvLine[];
  playMode: PlayMode;
  isComputerTurn: boolean;
  updateActiveSession: (updater: (session: Session) => Session) => void;
}

export function useBoardInteractions({
  game,
  lastMove,
  bestMoveUCI,
  multiPvs,
  playMode,
  isComputerTurn,
  updateActiveSession,
}: UseBoardInteractionsProps) {
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string } | null>(null);

  const gameFenRef = useRef(game.fen());
  useEffect(() => {
    gameFenRef.current = game.fen();
  }, [game]);

  const executeMove = useCallback(
    (from: string, to: string, promotion: 'q' | 'r' | 'b' | 'n' = 'q') => {
      const currentFen = gameFenRef.current;
      const gameCopy = new Chess(currentFen);

      try {
        const move = gameCopy.move({ from, to, promotion });
        if (!move) {
          return false;
        }

        updateActiveSession((session) => {
          if (session.fen !== currentFen) {
            return session;
          }
          return {
            ...session,
            fen: gameCopy.fen(),
            undoStack: [...session.undoStack, { fen: currentFen, san: move.san }],
            redoStack: [],
            lastMove: { from: move.from, to: move.to },
          };
        });
        setSelectedSquare(null);
        setPendingPromotion(null);
        return true;
      } catch {
        setSelectedSquare(null);
        setPendingPromotion(null);
        return false;
      }
    },
    [updateActiveSession]
  );

  const makeMoveUCI = useCallback(
    (uciMove: string) => {
      if (!uciMove || uciMove.length < 4) {
        return;
      }
      const from = uciMove.slice(0, 2);
      const to = uciMove.slice(2, 4);
      const rawPromo = uciMove[4]?.toLowerCase();
      const promo: 'q' | 'r' | 'b' | 'n' =
        rawPromo === 'r' || rawPromo === 'b' || rawPromo === 'n' ? rawPromo : 'q';
      executeMove(from, to, promo);
    },
    [executeMove]
  );

  const onDrop = useCallback(
    ({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) => {
      if (!targetSquare || isComputerTurn || pendingPromotion) {
        return false;
      }

      const currentFen = gameFenRef.current;
      const gameCopy = new Chess(currentFen);

      if (playMode === 'play-white' && gameCopy.turn() !== 'w') return false;
      if (playMode === 'play-black' && gameCopy.turn() !== 'b') return false;

      try {
        const legalMoves = gameCopy.moves({ square: sourceSquare as Square, verbose: true });
        const move = legalMoves.find((m) => m.to === targetSquare);
        if (!move) {
          return false;
        }

        if (move.promotion) {
          setPendingPromotion({ from: sourceSquare, to: targetSquare });
          return false;
        }

        return executeMove(sourceSquare, targetSquare);
      } catch {
        return false;
      }
    },
    [executeMove, isComputerTurn, pendingPromotion, playMode]
  );

  const onSquareClick = useCallback(
    ({ square }: { piece: unknown; square: string }) => {
      if (pendingPromotion || isComputerTurn) {
        return;
      }

      if (playMode === 'play-white' && game.turn() !== 'w') return;
      if (playMode === 'play-black' && game.turn() !== 'b') return;

      if (!selectedSquare) {
        const piece = game.get(square as Square);
        if (piece && piece.color === game.turn()) {
          setSelectedSquare(square);
        }
        return;
      }

      if (selectedSquare === square) {
        setSelectedSquare(null);
        return;
      }

      const pieceOnTarget = game.get(square as Square);
      if (pieceOnTarget && pieceOnTarget.color === game.turn()) {
        setSelectedSquare(square);
        return;
      }

      try {
        const legalMoves = game.moves({ square: selectedSquare as Square, verbose: true });
        const move = legalMoves.find((m) => m.to === square);
        if (!move) {
          setSelectedSquare(null);
          return;
        }

        if (move.promotion) {
          setPendingPromotion({ from: selectedSquare, to: square });
        } else {
          executeMove(selectedSquare, square);
        }
      } catch {
        setSelectedSquare(null);
      }
    },
    [executeMove, game, isComputerTurn, pendingPromotion, playMode, selectedSquare]
  );

  const legalMovesForSelected = useMemo(() => {
    if (!selectedSquare) {
      return [];
    }
    try {
      return game.moves({ square: selectedSquare as Square, verbose: true });
    } catch {
      return [];
    }
  }, [game, selectedSquare]);

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};

    if (lastMove) {
      styles[lastMove.from] = { backgroundColor: 'rgba(255, 255, 100, 0.35)' };
      styles[lastMove.to] = { backgroundColor: 'rgba(255, 255, 100, 0.55)' };
    }

    if (selectedSquare) {
      styles[selectedSquare] = {
        backgroundColor: 'rgba(91, 141, 239, 0.45)',
        boxShadow: 'inset 0 0 0 3px #5b8def',
      };

      for (const m of legalMovesForSelected) {
        const isCapture = Boolean(m.captured || m.san.includes('x'));
        if (isCapture) {
          styles[m.to] = {
            background: 'radial-gradient(circle, transparent 55%, rgba(239, 68, 68, 0.6) 56%)',
            borderRadius: '50%',
          };
        } else {
          styles[m.to] = {
            background: 'radial-gradient(circle, rgba(91, 141, 239, 0.65) 25%, transparent 26%)',
            borderRadius: '50%',
          };
        }
      }
    }

    if (game.isCheck()) {
      const board = game.board();
      const currentTurn = game.turn();
      for (const row of board) {
        for (const square of row) {
          if (square && square.type === 'k' && square.color === currentTurn) {
            styles[square.square] = { backgroundColor: 'rgba(255, 60, 60, 0.65)' };
          }
        }
      }
    }

    return styles;
  }, [lastMove, selectedSquare, legalMovesForSelected, game]);

  const arrows = useMemo(() => {
    if (game.isGameOver()) {
      return [];
    }

    const list: Array<{ startSquare: string; endSquare: string; color: string }> = [];

    if (multiPvs.length === 0 && bestMoveUCI && UCI_MOVE_RE.test(bestMoveUCI)) {
      list.push({
        startSquare: bestMoveUCI.slice(0, 2),
        endSquare: bestMoveUCI.slice(2, 4),
        color: '#33cc33',
      });
      return list;
    }

    for (const line of multiPvs) {
      if (!line.pv || line.pv.length === 0) {
        continue;
      }

      const firstMove = line.pv[0];
      if (!firstMove || !UCI_MOVE_RE.test(firstMove)) {
        continue;
      }
      if (line.multipv === 1) {
        list.push({
          startSquare: firstMove.slice(0, 2),
          endSquare: firstMove.slice(2, 4),
          color: '#33cc33',
        });

        if (line.pv.length > 1) {
          const secondMove = line.pv[1];
          if (secondMove && UCI_MOVE_RE.test(secondMove)) {
            list.push({
              startSquare: secondMove.slice(0, 2),
              endSquare: secondMove.slice(2, 4),
              color: '#ff3333',
            });
          }
        }
      } else {
        list.push({
          startSquare: firstMove.slice(0, 2),
          endSquare: firstMove.slice(2, 4),
          color: '#3399ff',
        });
      }
    }

    const seen = new Set<string>();
    return list.filter((arrow) => {
      const key = `${arrow.startSquare}${arrow.endSquare}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }, [bestMoveUCI, game, multiPvs]);

  return {
    selectedSquare,
    setSelectedSquare,
    pendingPromotion,
    setPendingPromotion,
    executeMove,
    makeMoveUCI,
    onDrop,
    onSquareClick,
    squareStyles,
    arrows,
  };
}
