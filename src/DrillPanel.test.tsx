// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DrillPanel } from './DrillPanel';
import { STARTER_DRILLS, type DrillItem } from './drills';

afterEach(() => {
  cleanup();
});

const NOW = 1_700_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const sampleGameDrill: DrillItem = {
  id: 'game-drill-1',
  fen: 'r1b1kb1r/ppp2ppp/2np1q2/1N2p3/2B1P3/8/PPPP1PPP/R1BQK2R w KQkq - 0 7',
  bestUci: 'b5c7',
  bestSan: 'Nxc7+',
  playedSan: 'd3',
  grade: 'missed_win',
  motifs: ['fork'],
  phase: 'middlegame',
  openingName: 'Italian Game',
  createdAt: NOW - DAY_MS,
  nextReviewAt: NOW - 1000,
  intervalDays: 0,
  ease: 2.5,
  reps: 0,
  lapses: 2,
  lastResult: 'failed',
};

const masteredDeckDrill: DrillItem = {
  ...STARTER_DRILLS[1],
  id: 'deck-mastered-1',
  createdAt: NOW - 10 * DAY_MS,
  nextReviewAt: NOW + 10 * DAY_MS,
  intervalDays: 10,
  reps: 4,
  lapses: 0,
  lastResult: 'solved',
};

const learningDeckDrill: DrillItem = {
  ...STARTER_DRILLS[2],
  id: 'deck-learning-1',
  createdAt: NOW - 2 * DAY_MS,
  nextReviewAt: NOW + DAY_MS,
  intervalDays: 1,
  reps: 1,
  lapses: 1,
  lastResult: 'solved',
};

describe('DrillPanel', () => {
  it('renders tabbed switcher, deck stats, weakness profile filters, and deck list actions', () => {
    const onStartDrills = vi.fn();
    const onRemoveFromDeck = vi.fn();

    render(
      <DrillPanel
        gameDrills={[sampleGameDrill]}
        deck={[sampleGameDrill, masteredDeckDrill, learningDeckDrill]}
        activeDrill={null}
        status="attempt"
        onStartDrills={onStartDrills}
        onReveal={vi.fn()}
        onSkip={vi.fn()}
        onNext={vi.fn()}
        onRemoveFromDeck={onRemoveFromDeck}
        now={NOW}
      />
    );

    const gameTab = screen.getByRole('tab', { name: 'This Game (1)' });
    const deckTab = screen.getByRole('tab', { name: 'My Deck (Due 1)' });
    expect(gameTab.getAttribute('aria-selected')).toBe('true');
    expect(deckTab.getAttribute('aria-selected')).toBe('false');

    // Switch to My Deck tab
    fireEvent.click(deckTab);
    expect(deckTab.getAttribute('aria-selected')).toBe('true');

    // Deck stats (Due: 1, Mastered: 1, Total: 3)
    const stats = screen.getByLabelText('Deck statistics');
    expect(stats.textContent).toContain('Due');
    expect(stats.textContent).toContain('Mastered');
    expect(stats.textContent).toContain('Total');

    // Mastery badges
    expect(screen.getAllByText('Due').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Mastered').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Learning')).toBeDefined();

    // Weakness profile pill filters deck
    const weakestBtn = screen.getByRole('button', { name: /Drill weakest: Fork/i });
    fireEvent.click(weakestBtn);
    expect(weakestBtn.getAttribute('aria-pressed')).toBe('true');

    const drillFilteredBtn = screen.getByRole('button', { name: /Drill Fork \(1\)/i });
    fireEvent.click(drillFilteredBtn);
    expect(onStartDrills).toHaveBeenCalledWith([sampleGameDrill], 'deck');

    // Remove item from deck
    const removeBtn = screen.getByRole('button', { name: /Remove drill d3 from deck/i });
    fireEvent.click(removeBtn);
    expect(onRemoveFromDeck).toHaveBeenCalledWith('game-drill-1');
  });

  it('cycles progressive hints 1 -> 2 -> 3 in active drill card and fires control callbacks', () => {
    const onReveal = vi.fn();
    const onSkip = vi.fn();
    const onNext = vi.fn();
    const onAskCoachWhy = vi.fn();

    render(
      <DrillPanel
        gameDrills={[sampleGameDrill]}
        deck={[sampleGameDrill]}
        activeDrill={sampleGameDrill}
        status="failed"
        queueIndex={0}
        queueTotal={3}
        onStartDrills={vi.fn()}
        onReveal={onReveal}
        onSkip={onSkip}
        onNext={onNext}
        onAskCoachWhy={onAskCoachWhy}
        now={NOW}
      />
    );

    expect(screen.getByText('White to move')).toBeDefined();
    expect(screen.getByText('Find a better move than d3')).toBeDefined();
    expect(screen.getByText('Not quite — try again')).toBeDefined();
    expect(screen.getByText('1 / 3')).toBeDefined();

    // Tier 1 hint
    const hintBtn = screen.getByRole('button', { name: /Hint \(1\/3\)/i });
    fireEvent.click(hintBtn);
    expect(screen.getByText(/Hint 1\/3:/i)).toBeDefined();
    expect(screen.getByText(/Look for a fork with your Knight/i)).toBeDefined();

    // Tier 2 hint
    fireEvent.click(screen.getByRole('button', { name: /Next Hint \(2\/3\)/i }));
    expect(screen.getByText(/Hint 2\/3:/i)).toBeDefined();
    expect(screen.getByText(/from b5/i)).toBeDefined();

    // Tier 3 hint
    fireEvent.click(screen.getByRole('button', { name: /Final Hint \(3\/3\)/i }));
    expect(screen.getByText(/Hint 3\/3:/i)).toBeDefined();
    expect(screen.getByText(/Play Nxc7\+/i)).toBeDefined();

    const maxedHintBtn = screen.getByRole('button', { name: /Hint \(3\/3\)/i }) as HTMLButtonElement;
    expect(maxedHintBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /Reveal/i }));
    expect(onReveal).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Skip/i }));
    expect(onSkip).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Next Drill/i }));
    expect(onNext).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Ask Coach Why/i }));
    expect(onAskCoachWhy).toHaveBeenCalledWith(sampleGameDrill);
  });

  it('starts starter tactics when deck and game drills are empty', () => {
    const onStartDrills = vi.fn();
    render(
      <DrillPanel
        gameDrills={[]}
        deck={[]}
        activeDrill={null}
        status="attempt"
        onStartDrills={onStartDrills}
        onReveal={vi.fn()}
        onSkip={vi.fn()}
        onNext={vi.fn()}
        now={NOW}
      />
    );

    const starterBtn = screen.getByRole('button', { name: /Practice Starter Tactics/i });
    fireEvent.click(starterBtn);
    expect(onStartDrills).toHaveBeenCalledWith([...STARTER_DRILLS], 'deck');
  });

  it('displays Solved! badge and disables Hint/Reveal when drill is solved', () => {
    render(
      <DrillPanel
        gameDrills={[]}
        deck={[STARTER_DRILLS[0]]}
        activeDrill={STARTER_DRILLS[0]}
        status="solved"
        onStartDrills={vi.fn()}
        onReveal={vi.fn()}
        onSkip={vi.fn()}
        onNext={vi.fn()}
        now={NOW}
      />
    );

    expect(screen.getByText('Find the best tactic')).toBeDefined();
    expect(screen.getByText('Solved!')).toBeDefined();
    expect((screen.getByRole('button', { name: /Hint/i }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Reveal/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('switches to My Deck when clicking a weakness pill from This Game and never leaks bestSan in remove labels', () => {
    const onSourceTabChange = vi.fn();
    render(
      <DrillPanel
        gameDrills={[sampleGameDrill]}
        deck={[STARTER_DRILLS[0], STARTER_DRILLS[1]]}
        activeDrill={null}
        status="attempt"
        onSourceTabChange={onSourceTabChange}
        onStartDrills={vi.fn()}
        onReveal={vi.fn()}
        onSkip={vi.fn()}
        onNext={vi.fn()}
        onRemoveFromDeck={vi.fn()}
        now={NOW}
      />
    );

    // Starts on This Game because gameDrills is non-empty
    expect(screen.getByRole('tab', { name: 'This Game (1)' }).getAttribute('aria-selected')).toBe('true');

    // Clicking weakness pill automatically switches to My Deck
    const weakestBtn = screen.getByRole('button', { name: /Drill weakest:/i });
    fireEvent.click(weakestBtn);
    expect(onSourceTabChange).toHaveBeenCalledWith('deck');
    expect(screen.getByRole('tab', { name: 'My Deck (Due 2)' }).getAttribute('aria-selected')).toBe('true');

    // Clear filter so both starter items render and check remove button labels do not leak bestSan
    fireEvent.click(weakestBtn);
    expect(screen.queryByRole('button', { name: /Nxc7\+/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Re8#/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove drill Italian Game from deck' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Remove drill tactical drill from deck' })).toBeDefined();
  });
});
