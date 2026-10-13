import { FaChessQueen, FaChessRook, FaChessBishop, FaChessKnight, FaChessPawn } from 'react-icons/fa';
import type { PieceType } from './material';

interface CapturedPiecesProps {
  captured: PieceType[];
  capturedColor: 'w' | 'b';
  advantage: number;
  playerName: string;
}

const ICONS: Record<PieceType, React.ComponentType<{ className?: string }>> = {
  q: FaChessQueen,
  r: FaChessRook,
  b: FaChessBishop,
  n: FaChessKnight,
  p: FaChessPawn,
};

export function CapturedPieces({ captured, capturedColor, advantage, playerName }: CapturedPiecesProps) {
  const pieceColorClass = capturedColor === 'w' ? 'white-captured-piece' : 'black-captured-piece';

  return (
    <div className="captured-row" aria-label={`${playerName} captured pieces`}>
      <span className="captured-player-name">{playerName}</span>
      <div className="captured-pieces-list">
        {captured.map((type, index) => {
          const Icon = ICONS[type];
          return (
            <span key={index} className={`captured-piece-icon ${pieceColorClass}`} title={type.toUpperCase()}>
              <Icon />
            </span>
          );
        })}
      </div>
      {advantage > 0 && <span className="material-advantage-badge">+{advantage}</span>}
    </div>
  );
}
