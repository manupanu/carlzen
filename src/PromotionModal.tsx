import { useEffect } from 'react';
import { FaChessQueen, FaChessKnight, FaChessRook, FaChessBishop } from 'react-icons/fa';

export type PromotionPiece = 'q' | 'n' | 'r' | 'b';

interface PromotionModalProps {
  color: 'w' | 'b';
  onSelect: (piece: PromotionPiece) => void;
  onCancel: () => void;
}

export function PromotionModal({ color, onSelect, onCancel }: PromotionModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      } else if (e.key.toLowerCase() === 'q') {
        onSelect('q');
      } else if (e.key.toLowerCase() === 'n') {
        onSelect('n');
      } else if (e.key.toLowerCase() === 'r') {
        onSelect('r');
      } else if (e.key.toLowerCase() === 'b') {
        onSelect('b');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel, onSelect]);

  const pieceColorClass = color === 'w' ? 'white-piece' : 'black-piece';

  return (
    <div className="promotion-modal-backdrop" onClick={onCancel} role="presentation">
      <div
        className="promotion-modal glass-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Pawn Promotion"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="promotion-title">Promote Pawn</div>
        <div className="promotion-options">
          <button
            type="button"
            className={`promotion-btn ${pieceColorClass}`}
            onClick={() => onSelect('q')}
            aria-label="Promote to Queen (Q)"
            title="Queen (Q)"
            autoFocus
          >
            <FaChessQueen />
            <span className="promotion-label">Queen</span>
          </button>
          <button
            type="button"
            className={`promotion-btn ${pieceColorClass}`}
            onClick={() => onSelect('n')}
            aria-label="Promote to Knight (N)"
            title="Knight (N)"
          >
            <FaChessKnight />
            <span className="promotion-label">Knight</span>
          </button>
          <button
            type="button"
            className={`promotion-btn ${pieceColorClass}`}
            onClick={() => onSelect('r')}
            aria-label="Promote to Rook (R)"
            title="Rook (R)"
          >
            <FaChessRook />
            <span className="promotion-label">Rook</span>
          </button>
          <button
            type="button"
            className={`promotion-btn ${pieceColorClass}`}
            onClick={() => onSelect('b')}
            aria-label="Promote to Bishop (B)"
            title="Bishop (B)"
          >
            <FaChessBishop />
            <span className="promotion-label">Bishop</span>
          </button>
        </div>
      </div>
    </div>
  );
}
