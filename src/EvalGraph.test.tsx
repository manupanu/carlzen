// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EvalGraph } from './EvalGraph';

afterEach(() => {
  cleanup();
});

describe('EvalGraph', () => {
  it('hides the SVG curve when no position evals exist yet', () => {
    const { container } = render(
      <EvalGraph
        moves={['e4', 'e5']}
        reviews={[undefined, undefined]}
        evals={[]}
        activeMoveIndex={1}
        onSelectMove={vi.fn()}
        onAnalyzeGame={vi.fn()}
        isAnalyzingGame={false}
        reviewProgress={null}
      />
    );
    expect(container.querySelector('.eval-svg-container')).toBeNull();
  });

  it('shows dash instead of 100% when one side has no reviewed moves and respects firstMoveIsBlack', () => {
    const { container } = render(
      <EvalGraph
        moves={['e5']}
        reviews={[{ grade: 'blunder', lostPct: 30 }]}
        evals={[{ cp: 0 }, { cp: 300 }]}
        firstMoveIsBlack={true}
        activeMoveIndex={0}
        onSelectMove={vi.fn()}
        onAnalyzeGame={vi.fn()}
        isAnalyzingGame={false}
        reviewProgress={null}
      />
    );
    expect(container.querySelector('.white-accuracy .accuracy-value')?.textContent).toBe('—');
    expect(container.querySelector('.black-accuracy .accuracy-value')?.textContent).toBe('70%');
  });

  it('clamps progress safely when total is 0 and invokes onSelectMove on step clicks', () => {
    const onSelectMove = vi.fn();
    render(
      <EvalGraph
        moves={['e4', 'e5']}
        reviews={[{ grade: 'best', lostPct: 0 }, { grade: 'good', lostPct: 2 }]}
        evals={[{ cp: 15 }, { cp: 20 }, { cp: 10 }]}
        activeMoveIndex={1}
        onSelectMove={onSelectMove}
        onAnalyzeGame={vi.fn()}
        isAnalyzingGame={true}
        reviewProgress={{ current: 0, total: 0 }}
      />
    );
    const bar = screen.getByRole('progressbar', { name: /Game review progress/i });
    expect(bar.getAttribute('aria-valuenow')).toBe('0');

    const stepBtn = screen.getByRole('button', { name: /Jump to move e4/i });
    fireEvent.click(stepBtn);
    expect(onSelectMove).toHaveBeenCalledWith(0);
  });

  it('formats tooltip move numbering correctly when firstMoveIsBlack is true or false', () => {
    const { rerender } = render(
      <EvalGraph
        moves={['e5', 'Nf3', 'Nc6']}
        reviews={[undefined, undefined, undefined]}
        evals={[{ cp: 0 }, { cp: -20 }, { cp: 30 }, { cp: 15 }]}
        firstMoveIsBlack={true}
        activeMoveIndex={2}
        onSelectMove={vi.fn()}
        onAnalyzeGame={vi.fn()}
        isAnalyzingGame={false}
        reviewProgress={null}
      />
    );

    expect(screen.getByRole('button', { name: /Jump to move Start/i }).getAttribute('title')).toBe('Start (0.00)');
    expect(screen.getByRole('button', { name: /Jump to move e5/i }).getAttribute('title')).toBe('1... e5 (-0.20)');
    expect(screen.getByRole('button', { name: /Jump to move Nf3/i }).getAttribute('title')).toBe('2. Nf3 (+0.30)');
    expect(screen.getByRole('button', { name: /Jump to move Nc6/i }).getAttribute('title')).toBe('2... Nc6 (+0.15)');

    rerender(
      <EvalGraph
        moves={['e4', 'e5']}
        reviews={[undefined, undefined]}
        evals={[{ cp: 0 }, { cp: 20 }, { cp: 10 }]}
        firstMoveIsBlack={false}
        activeMoveIndex={1}
        onSelectMove={vi.fn()}
        onAnalyzeGame={vi.fn()}
        isAnalyzingGame={false}
        reviewProgress={null}
      />
    );

    expect(screen.getByRole('button', { name: /Jump to move Start/i }).getAttribute('title')).toBe('Start (0.00)');
    expect(screen.getByRole('button', { name: /Jump to move e4/i }).getAttribute('title')).toBe('1. e4 (+0.20)');
    expect(screen.getByRole('button', { name: /Jump to move e5/i }).getAttribute('title')).toBe('1... e5 (+0.10)');
  });
});
