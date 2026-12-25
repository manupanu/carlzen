// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { STARTER_DRILLS } from './drills';
import { START_FEN } from './sessions';

interface MockBoardOptions {
  position: string;
  boardOrientation: 'white' | 'black';
  onPieceDrop?: (args: { sourceSquare: string; targetSquare: string | null }) => boolean;
  darkSquareStyle?: { backgroundColor?: string };
  lightSquareStyle?: { backgroundColor?: string };
  squareStyles?: Record<string, Record<string, string>>;
  arrows?: Array<{ startSquare: string; endSquare: string; color: string }>;
}

let latestBoardOptions: MockBoardOptions | null = null;

vi.mock('react-chessboard', () => ({
  Chessboard: ({ options }: { options: MockBoardOptions }) => {
    latestBoardOptions = options;
    return (
      <div
        data-testid="mock-chessboard"
        data-fen={options.position}
        data-orientation={options.boardOrientation}
        data-dark-color={options.darkSquareStyle?.backgroundColor ?? ''}
        data-light-color={options.lightSquareStyle?.backgroundColor ?? ''}
        data-arrows={JSON.stringify(options.arrows ?? [])}
      />
    );
  },
}));

const mockGetCoachFeedback = vi.fn(
  async (_payload: unknown, onChunk: (chunk: string) => void, _signal?: AbortSignal) => {
    void _signal;
    onChunk('Mocked coach insight.');
  }
);

vi.mock('./ai', () => ({
  getCoachFeedback: (payload: unknown, onChunk: (chunk: string) => void, signal?: AbortSignal) =>
    mockGetCoachFeedback(payload, onChunk, signal),
}));

vi.mock('./engine', () => ({
  buildNullMoveFen: () => null,
  Engine: class MockEngine {
    eloRange = { min: 1320, max: 3190 };
    private cb: (msg: unknown) => void;
    constructor(cb: (msg: unknown) => void) {
      this.cb = cb;
      queueMicrotask(() => this.cb({ type: 'ready' }));
    }
    evaluatePosition(fen: string, _depth: number, searchId = 1) {
      if (fen === START_FEN) {
        queueMicrotask(() => {
          this.cb({
            type: 'eval',
            searchId,
            result: {
              multipv: 1,
              cp: 35,
              depth: 12,
              pv: ['e2e4', 'e7e5', 'g1f3'],
            },
          });
          this.cb({
            type: 'bestmove',
            searchId,
            data: 'e2e4',
          });
        });
      }
    }
    setStrength() {}
    stop() {}
    quit() {}
  },
}));

import App from './App';

beforeEach(() => {
  localStorage.clear();
  latestBoardOptions = null;
  mockGetCoachFeedback.mockClear();
});

afterEach(() => {
  cleanup();
});

describe('App integration flows', () => {
  it('does not auto-open SettingsSheet on first launch and defaults to Coach tab', () => {
    render(<App />);

    expect(screen.queryByRole('dialog', { name: /Application settings/i })).toBeNull();
    expect(screen.getByRole('tab', { name: /Coach/i }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Drills/i }).textContent).toContain(
      String(STARTER_DRILLS.length)
    );
  });

  it('opens and closes ShortcutsModal with ? and Escape, and ignores shortcuts inside inputs', () => {
    render(<App />);

    expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).toBeNull();

    fireEvent.keyDown(window, { key: '?' });
    expect(screen.getByRole('dialog', { name: /Keyboard Shortcuts/i })).toBeDefined();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).toBeNull();

    // Switch to Tools and focus textarea — '?' must NOT open shortcuts modal while typing
    fireEvent.click(screen.getByRole('tab', { name: /Tools/i }));
    const textarea = screen.getByLabelText(/FEN or PGN input/i);
    fireEvent.keyDown(textarea, { key: '?' });
    expect(screen.queryByRole('dialog', { name: /Keyboard Shortcuts/i })).toBeNull();
  });

  it('toggles sound and threat via header button and keyboard shortcuts', () => {
    render(<App />);

    const soundBtn = screen.getByRole('button', { name: /Mute sound effects/i });
    expect(soundBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(soundBtn);
    expect(screen.getByRole('button', { name: /Unmute sound effects/i }).getAttribute('aria-pressed')).toBe(
      'false'
    );

    fireEvent.keyDown(window, { key: 'm' });
    expect(screen.getByRole('button', { name: /Mute sound effects/i }).getAttribute('aria-pressed')).toBe(
      'true'
    );

    const threatBtn = screen.getByRole('button', { name: /Toggle opponent threat/i });
    expect(threatBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(window, { key: 't' });
    expect(screen.getByRole('button', { name: /Toggle opponent threat/i }).getAttribute('aria-pressed')).toBe(
      'true'
    );
  });

  it('switches board theme from SettingsSheet and persists it', () => {
    const { container } = render(<App />);

    expect(container.querySelector('.app-container')?.getAttribute('data-board-theme')).toBe('sage');

    fireEvent.click(screen.getByRole('button', { name: /Open settings/i }));
    expect(screen.getByRole('dialog', { name: /Application settings/i })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Walnut/i }));
    expect(container.querySelector('.app-container')?.getAttribute('data-board-theme')).toBe('walnut');
    expect(screen.getByTestId('mock-chessboard').getAttribute('data-dark-color')).toBe('#b58863');

    const saved = JSON.parse(localStorage.getItem('carlzen_preferences') || '{}');
    expect(saved.boardTheme).toBe('walnut');
  });

  it('runs interactive starter drill on the board with hints, verification, and clean exit', () => {
    const { container } = render(<App />);

    fireEvent.click(screen.getByRole('tab', { name: /Drills/i }));
    fireEvent.click(screen.getByRole('button', { name: /Start Due Drills/i }));

    // First starter drill is starter-fork-1 (bestUci: b5c7)
    const firstDrill = STARTER_DRILLS[0];
    expect(screen.getByTestId('mock-chessboard').getAttribute('data-fen')).toBe(firstDrill.fen);
    expect(screen.getByTestId('mock-chessboard').getAttribute('data-orientation')).toBe('white');

    // Wrong legal move should fail without mutating the underlying session
    act(() => {
      latestBoardOptions?.onPieceDrop?.({ sourceSquare: 'd2', targetSquare: 'd3' });
    });
    expect(screen.getByText(/Not quite — try again/i)).toBeDefined();

    // Progressive hints: Tier 1 -> Tier 2 (highlights source square b5) -> Tier 3 (amber arrow b5c7)
    fireEvent.click(screen.getAllByRole('button', { name: /Hint \(1\/3\)/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Next Hint \(2\/3\)/i }));
    expect(latestBoardOptions?.squareStyles?.b5).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Final Hint \(3\/3\)/i }));
    expect(latestBoardOptions?.arrows).toEqual([
      { startSquare: 'b5', endSquare: 'c7', color: 'rgba(245, 158, 11, 0.9)' },
    ]);

    // Correct move solves the drill
    act(() => {
      latestBoardOptions?.onPieceDrop?.({ sourceSquare: 'b5', targetSquare: 'c7' });
    });
    expect(screen.getByText(/Solved!/i)).toBeDefined();

    // Solved drill hides BoardControls Hint button and ignores H shortcut
    expect(container.querySelector('.board-hint-btn')).toBeNull();
    fireEvent.keyDown(window, { key: 'h' });
    expect(screen.getByText(/Solved!/i)).toBeDefined();

    // Exit restores session board cleanly
    fireEvent.click(screen.getByRole('button', { name: /^Exit$/i }));
    expect(screen.getByTestId('mock-chessboard').getAttribute('data-fen')).toBe(START_FEN);
  });

  it('enforces spoiler-free Play-vs-Computer mode, clears prior advice, hides follow-up, and supports hints', async () => {
    render(<App />);

    // Enable AI Coach, wait for engine + follow-up UI, then ask a follow-up in analysis mode
    fireEvent.click(screen.getByLabelText(/Enable AI Coach advice/i));
    expect(await screen.findByLabelText(/Ask CarlZen a follow-up question/i)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Best plan\?/i }));
    expect(await screen.findByText(/Mocked coach insight\./i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Play White/i }));

    // Prior analysis advice cleared, follow-up & threat toggle hidden, progressive hints visible
    expect(screen.queryByText(/Mocked coach insight\./i)).toBeNull();
    expect(screen.queryByLabelText(/Ask CarlZen a follow-up question/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Toggle opponent threat/i })).toBeNull();
    expect(screen.getByRole('button', { name: /^Hint$/i })).toBeDefined();
    expect(await screen.findByText(/Need a hint\?/i)).toBeDefined();

    fireEvent.keyDown(window, { key: 'h' });
    expect(screen.getByRole('button', { name: /Idea/i }).getAttribute('aria-pressed')).toBe('true');
  });

  it('supports non-destructive PV preview, exits on board drop, plays real PV move, and clears on Add Tab', async () => {
    render(<App />);

    // Wait for MultiPV tokens from MockEngine (e4, e5, Nf3)
    const tokenNf3 = await screen.findByRole('button', { name: /^Nf3$/i });
    fireEvent.click(tokenNf3);

    expect(screen.getByRole('region', { name: /Variation preview/i })).toBeDefined();
    expect(screen.getByTestId('mock-chessboard').getAttribute('data-fen')).not.toBe(START_FEN);

    // Dragging a piece while previewing exits PV preview cleanly without mutating game history
    act(() => {
      latestBoardOptions?.onPieceDrop?.({ sourceSquare: 'd7', targetSquare: 'd6' });
    });
    expect(screen.queryByRole('region', { name: /Variation preview/i })).toBeNull();
    expect(screen.getByTestId('mock-chessboard').getAttribute('data-fen')).toBe(START_FEN);

    // Re-enter preview, then click Play on the engine variation row -> applies real e2e4 move to session
    fireEvent.click(await screen.findByRole('button', { name: /^Nf3$/i }));
    expect(screen.getByRole('region', { name: /Variation preview/i })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /^Play e4$/i }));
    expect(screen.queryByRole('region', { name: /Variation preview/i })).toBeNull();
    expect(screen.getByTestId('mock-chessboard').getAttribute('data-fen')).toContain('4P3');

    // Adding a new tab exits any active drill cleanly
    fireEvent.click(screen.getByRole('tab', { name: /Drills/i }));
    fireEvent.click(screen.getByRole('button', { name: /Start Due Drills/i }));
    expect(screen.getByTestId('mock-chessboard').getAttribute('data-fen')).toBe(STARTER_DRILLS[0].fen);
    fireEvent.click(screen.getByTitle(/New Game/i));
    expect(screen.getByTestId('mock-chessboard').getAttribute('data-fen')).toBe(START_FEN);
  });

  it('triggers Coach explanation when clicking Ask Coach Why from an active drill', async () => {
    render(<App />);

    fireEvent.click(screen.getByRole('tab', { name: /Drills/i }));
    fireEvent.click(screen.getByRole('button', { name: /Start Due Drills/i }));
    mockGetCoachFeedback.mockClear();

    fireEvent.click(screen.getByRole('button', { name: /Ask Coach Why/i }));

    // Switches to Coach tab, opens drill FEN, and invokes getCoachFeedback after deferred timer
    expect(screen.getByRole('tab', { name: /Coach/i }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('mock-chessboard').getAttribute('data-fen')).toBe(STARTER_DRILLS[0].fen);
    expect(await screen.findByText(/Mocked coach insight\./i)).toBeDefined();
    expect(mockGetCoachFeedback).toHaveBeenCalledTimes(1);
  });

  it('renders destination-square 9-tier grade badge accurately for both orientations and hides in Play mode', () => {
    const gradedSession = [
      {
        id: 'sess-graded',
        name: 'Graded Game',
        fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        orientation: 'white',
        undoStack: [
          {
            fen: START_FEN,
            san: 'e4',
            review: { grade: 'brilliant', lostPct: 0 },
          },
        ],
        redoStack: [],
        lastMove: { from: 'e2', to: 'e4' },
        updatedAt: Date.now(),
      },
    ];
    localStorage.setItem('carlzen_sessions', JSON.stringify(gradedSession));
    localStorage.setItem('carlzen_active_session', 'sess-graded');

    const { container } = render(<App />);

    const badge = container.querySelector('.board-grade-badge') as HTMLElement | null;
    expect(badge).not.toBeNull();
    expect(badge?.getAttribute('data-square')).toBe('e4');
    expect(badge?.getAttribute('data-grade')).toBe('brilliant');
    expect(badge?.textContent).toBe('!!');
    // White orientation: e4 -> file 4 (col 4 -> left 62.5%), rank 3 (row 4 -> top 50%)
    expect(badge?.style.left).toBe('62.5%');
    expect(badge?.style.top).toBe('50%');

    // Flip board -> Black orientation: e4 -> col 3 (left 50%), row 3 (top 37.5%)
    fireEvent.keyDown(window, { key: 'f' });
    const flippedBadge = container.querySelector('.board-grade-badge') as HTMLElement | null;
    expect(flippedBadge?.style.left).toBe('50%');
    expect(flippedBadge?.style.top).toBe('37.5%');

    // Switch to Play White -> badge hides
    fireEvent.click(screen.getByRole('button', { name: /Play White/i }));
    expect(container.querySelector('.board-grade-badge')).toBeNull();
  });

  it('shows multi-game PGN picker in Tools tab and auto-names imported tab', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('tab', { name: /Tools/i }));
    const textarea = screen.getByLabelText(/FEN or PGN input/i);

    const multiPgn = [
      '[White "Carlsen"]',
      '[Black "Nakamura"]',
      '[Result "1-0"]',
      '',
      '1. e4 e5 2. Nf3 Nc6 1-0',
      '',
      '[White "Ding"]',
      '[Black "Gukesh"]',
      '[Result "1/2-1/2"]',
      '',
      '1. d4 d5 1/2-1/2',
    ].join('\n');

    fireEvent.change(textarea, { target: { value: multiPgn } });

    expect(screen.getByText(/Found 2 games/i)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Carlsen vs Nakamura/i }));
    expect(screen.getByText('Carlsen vs Nakamura')).toBeDefined();
  });
});
