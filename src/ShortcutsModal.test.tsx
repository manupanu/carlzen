// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ShortcutsModal } from './ShortcutsModal';

afterEach(() => {
  cleanup();
});

describe('ShortcutsModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<ShortcutsModal isOpen={false} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders accessible dialog with grouped keyboard shortcuts when open', () => {
    render(<ShortcutsModal isOpen={true} onClose={vi.fn()} />);

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('shortcuts-modal-title');

    expect(screen.getByText('Keyboard Shortcuts')).toBeDefined();
    expect(screen.getByText('Navigation')).toBeDefined();
    expect(screen.getByText('Coaching & Analysis')).toBeDefined();
    expect(screen.getByText('Board & Modes')).toBeDefined();
    expect(screen.getByText('Toggle opponent threat arrow')).toBeDefined();
    expect(screen.getByText('Flip board orientation')).toBeDefined();
  });

  it('closes on Escape key, backdrop click, and close button, but not on dialog body click', () => {
    const onClose = vi.fn();
    const { container } = render(<ShortcutsModal isOpen={true} onClose={onClose} />);

    // Clicking inside the dialog should not close it
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();

    // Pressing Escape closes the modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Clicking backdrop closes the modal
    const backdrop = container.querySelector('.shortcuts-backdrop')!;
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);

    // Clicking close button closes the modal
    fireEvent.click(screen.getByRole('button', { name: /Close keyboard shortcuts/i }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
