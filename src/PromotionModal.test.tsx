// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { PromotionModal } from './PromotionModal';

afterEach(() => {
  cleanup();
});

describe('PromotionModal', () => {
  it('renders all four promotion piece options', () => {
    const onSelect = vi.fn();
    const onCancel = vi.fn();

    render(<PromotionModal color="w" onSelect={onSelect} onCancel={onCancel} />);

    expect(screen.getByRole('button', { name: /Promote to Queen/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Promote to Knight/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Promote to Rook/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Promote to Bishop/i })).toBeDefined();
  });

  it('calls onSelect with piece type when clicked', () => {
    const onSelect = vi.fn();
    const onCancel = vi.fn();

    render(<PromotionModal color="w" onSelect={onSelect} onCancel={onCancel} />);

    fireEvent.click(screen.getByRole('button', { name: /Promote to Queen/i }));
    expect(onSelect).toHaveBeenCalledWith('q');

    fireEvent.click(screen.getByRole('button', { name: /Promote to Knight/i }));
    expect(onSelect).toHaveBeenCalledWith('n');
  });

  it('handles keyboard shortcuts for piece selection and cancel', () => {
    const onSelect = vi.fn();
    const onCancel = vi.fn();

    render(<PromotionModal color="b" onSelect={onSelect} onCancel={onCancel} />);

    fireEvent.keyDown(window, { key: 'q' });
    expect(onSelect).toHaveBeenCalledWith('q');

    fireEvent.keyDown(window, { key: 'r' });
    expect(onSelect).toHaveBeenCalledWith('r');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalled();
  });

  it('ignores keyboard shortcuts when modifier keys are held', () => {
    const onSelect = vi.fn();
    const onCancel = vi.fn();

    render(<PromotionModal color="w" onSelect={onSelect} onCancel={onCancel} />);

    fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'n', metaKey: true });
    fireEvent.keyDown(window, { key: 'q', altKey: true });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('cancels when backdrop is clicked', () => {
    const onSelect = vi.fn();
    const onCancel = vi.fn();

    const { container } = render(<PromotionModal color="w" onSelect={onSelect} onCancel={onCancel} />);
    const backdrop = container.querySelector('.promotion-modal-backdrop');
    expect(backdrop).toBeDefined();
    if (backdrop) {
      fireEvent.click(backdrop);
      expect(onCancel).toHaveBeenCalled();
    }
  });
});
