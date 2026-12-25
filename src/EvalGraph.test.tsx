// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EvalGraph } from './EvalGraph';
import type { PhaseAccuracySummary } from './chessInsights';
import type { MoveReview } from './live/review';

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

  it('renders 9-tier grade markers on SVG curve and 9-tier count tags', () => {
    const reviews: MoveReview[] = [
      { grade: 'brilliant', lostPct: 0 },
      { grade: 'great', lostPct: 0 },
      { grade: 'inaccuracy', lostPct: 7 },
      { grade: 'mistake', lostPct: 14 },
      { grade: 'blunder', lostPct: 30 },
      { grade: 'missed_win', lostPct: 22 },
    ];
    const { container } = render(
      <EvalGraph
        moves={['Bxh7+', 'Kxh7', 'Ng5+', 'Kg8', 'Qh5', 'Re8']}
        reviews={reviews}
        evals={[{ cp: 50 }, { cp: 250 }, { cp: 250 }, { cp: 180 }, { cp: 40 }, { cp: -200 }, { cp: 10 }]}
        activeMoveIndex={5}
        onSelectMove={vi.fn()}
        onAnalyzeGame={vi.fn()}
        isAnalyzingGame={false}
        reviewProgress={null}
      />
    );

    expect(container.querySelector('.marker-brilliant')?.getAttribute('fill')).toBe('#14b8a6');
    expect(container.querySelector('.marker-great')?.getAttribute('fill')).toBe('#3b82f6');
    expect(container.querySelector('.marker-inaccuracy')?.getAttribute('fill')).toBe('#eab308');
    expect(container.querySelector('.marker-mistake')?.getAttribute('fill')).toBe('#f97316');
    expect(container.querySelector('.marker-blunder')?.getAttribute('fill')).toBe('#ef4444');
    expect(container.querySelector('.marker-missed_win')?.getAttribute('fill')).toBe('#f43f5e');

    expect(screen.getByText('1 Brilliant')).toBeDefined();
    expect(screen.getByText('1 Great')).toBeDefined();
    expect(screen.getByText('1 Inaccuracy')).toBeDefined();
    expect(screen.getByText('1 Mistake')).toBeDefined();
    expect(screen.getByText('1 Blunder')).toBeDefined();
    expect(screen.getByText('1 Missed Win')).toBeDefined();
  });

  it('renders estimated Elo badge, phase breakdown pills, key moments, and review action buttons', () => {
    const onJumpKeyMoment = vi.fn();
    const onStartRetryMistakes = vi.fn();
    const onSaveMistakesToDeck = vi.fn();
    const onExportAnnotatedPgn = vi.fn();

    const emptyCounts = {
      book: 0,
      brilliant: 0,
      great: 0,
      best: 0,
      good: 0,
      inaccuracy: 0,
      mistake: 0,
      blunder: 0,
      missed_win: 0,
    };

    const phaseSummary: PhaseAccuracySummary = {
      opening: { moves: 6, counts: { ...emptyCounts, book: 6 }, accuracy: 96 },
      middlegame: { moves: 12, counts: { ...emptyCounts, best: 10, mistake: 2 }, accuracy: 81 },
      endgame: null,
    };

    render(
      <EvalGraph
        moves={['e4', 'e5', 'Nf3', 'Nc6']}
        reviews={[
          { grade: 'book', lostPct: 0 },
          { grade: 'book', lostPct: 0 },
          { grade: 'best', lostPct: 0 },
          { grade: 'blunder', lostPct: 28, bestSan: 'Nf6' },
        ]}
        evals={[{ cp: 0 }, { cp: 15 }, { cp: 10 }, { cp: 20 }, { cp: 280 }]}
        activeMoveIndex={3}
        onSelectMove={vi.fn()}
        onAnalyzeGame={vi.fn()}
        isAnalyzingGame={false}
        reviewProgress={null}
        estimatedElo={1840}
        phaseSummary={phaseSummary}
        keyMoments={[3]}
        onJumpKeyMoment={onJumpKeyMoment}
        retryMistakesCount={2}
        onStartRetryMistakes={onStartRetryMistakes}
        onSaveMistakesToDeck={onSaveMistakesToDeck}
        savedMistakesFeedback="Saved 2 mistakes to deck"
        onExportAnnotatedPgn={onExportAnnotatedPgn}
      />
    );

    expect(screen.getByText('Est. Elo 1840')).toBeDefined();
    expect(screen.getByRole('group', { name: /Accuracy by game phase/i })).toBeDefined();
    expect(screen.getByText('Opening')).toBeDefined();
    expect(screen.getByText('96%')).toBeDefined();
    expect(screen.getByText('Middlegame')).toBeDefined();
    expect(screen.getByText('81%')).toBeDefined();
    expect(screen.getByText('Endgame')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Previous key moment/i }));
    expect(onJumpKeyMoment).toHaveBeenCalledWith('prev');

    fireEvent.click(screen.getByRole('button', { name: /Next key moment/i }));
    expect(onJumpKeyMoment).toHaveBeenCalledWith('next');

    fireEvent.click(screen.getByRole('button', { name: /Retry Mistakes \(2\)/i }));
    expect(onStartRetryMistakes).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Save to Deck/i }));
    expect(onSaveMistakesToDeck).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Export PGN/i }));
    expect(onExportAnnotatedPgn).toHaveBeenCalledTimes(1);

    expect(screen.getByRole('status').textContent).toBe('Saved 2 mistakes to deck');
  });
});
