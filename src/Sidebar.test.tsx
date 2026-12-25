// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Sidebar, type SidebarProps } from './Sidebar';
import { STARTER_DRILLS } from './drills';

afterEach(() => {
  cleanup();
});

describe('Sidebar', () => {
  const defaultCoachProps: SidebarProps['coachProps'] = {
    evaluation: '+0.2',
    bestMoveSAN: 'e4',
    coachAdvice: 'Good opening choice.',
    isCoaching: false,
    isAnalyzing: false,
    analysisStatus: '',
    analysisProgress: 100,
    analysisProgressLabel: 'Depth 18',
    isEngineReady: true,
    gameStatus: '',
    makeBestMove: vi.fn(),
    isAiSummaryEnabled: true,
  };

  const defaultProps: SidebarProps = {
    soundEnabled: true,
    onToggleSound: vi.fn(),
    onOpenShortcuts: vi.fn(),
    onOpenSettings: vi.fn(),
    dueDrillsCount: 3,
    isLiveSharing: false,
    fenInput: '',
    setFenInput: vi.fn(),
    onImportFenOrPgn: vi.fn(),
    onReset: vi.fn(),
    fenError: '',
    moveHistory: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'],
    activeMoveIndex: 5,
    onSelectMove: vi.fn(),
    moveReviews: [
      { grade: 'book', lostPct: 0 },
      { grade: 'best', lostPct: 0 },
      { grade: 'great', lostPct: 1 },
      { grade: 'inaccuracy', lostPct: 8 },
      { grade: 'brilliant', lostPct: 0 },
      { grade: 'missed_win', lostPct: 22, bestSan: 'Nxe4' },
    ],
    evalScores: [{ cp: 20 }, { cp: 25 }, { cp: 20 }, { cp: 30 }, { cp: 15 }, { cp: 120 }, { cp: 10 }],
    opening: { eco: 'C50', name: 'Italian Game' },
    onAnalyzeGame: vi.fn(),
    isAnalyzingGame: false,
    reviewProgress: null,
    onCancelAnalysis: vi.fn(),
    phaseSummary: {
      opening: { moves: 4, accuracy: 92, counts: { book: 1, brilliant: 0, great: 1, best: 1, good: 0, inaccuracy: 1, mistake: 0, blunder: 0, missed_win: 0 } },
      middlegame: { moves: 2, accuracy: 80, counts: { book: 0, brilliant: 1, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 1 } },
      endgame: null,
    },
    estimatedElo: 1850,
    keyMoments: [4, 5],
    onJumpKeyMoment: vi.fn(),
    retryMistakesCount: 2,
    onStartRetryMistakes: vi.fn(),
    onSaveMistakesToDeck: vi.fn(),
    onExportAnnotatedPgn: vi.fn(),
    engineDepth: 18,
    setEngineDepth: vi.fn(),
    engineElo: null,
    setEngineElo: vi.fn(),
    eloRange: { min: 1320, max: 3190 },
    showThreat: false,
    onToggleThreat: vi.fn(),
    aiCoachEnabled: true,
    setAiCoachEnabled: vi.fn(),
    coachProps: defaultCoachProps,
    drillProps: {
      gameDrills: [],
      deck: [...STARTER_DRILLS],
      activeDrill: null,
      status: 'attempt',
      onStartDrills: vi.fn(),
      onReveal: vi.fn(),
      onSkip: vi.fn(),
      onNext: vi.fn(),
    },
  };

  it('renders header with sound, shortcuts, settings buttons and 4-tab bar defaulting to Coach', () => {
    render(<Sidebar {...defaultProps} isLiveSharing />);

    expect(screen.getByText('CarlZen')).toBeDefined();
    expect(screen.getByRole('tab', { name: /Coach/i }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Review/i }).getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('tab', { name: /Drills/i }).textContent).toContain('3');
    expect(screen.getByLabelText('Screen sharing active')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Mute sound effects/i }));
    expect(defaultProps.onToggleSound).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Open keyboard shortcuts/i }));
    expect(defaultProps.onOpenShortcuts).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Open settings/i }));
    expect(defaultProps.onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('toggles AI coach checkbox on the Coach tab', () => {
    const setAiCoachEnabled = vi.fn();
    render(<Sidebar {...defaultProps} setAiCoachEnabled={setAiCoachEnabled} />);

    const toggle = screen.getByLabelText(/Enable AI Coach advice/i);
    fireEvent.click(toggle);
    expect(setAiCoachEnabled).toHaveBeenCalledWith(false);
  });

  it('switches to Review tab and displays opening, 9-tier move history, and EvalGraph metadata', () => {
    const onSelectMove = vi.fn();
    render(<Sidebar {...defaultProps} onSelectMove={onSelectMove} />);

    fireEvent.click(screen.getByRole('tab', { name: /Review/i }));

    expect(screen.getByText('Italian Game')).toBeDefined();
    expect(screen.getByText('C50')).toBeDefined();
    expect(screen.getByLabelText('Book move')).toBeDefined();
    expect(screen.getByText('!!')).toBeDefined();
    expect(screen.getByText('✕')).toBeDefined();
    expect(screen.getByText(/Est\. Elo 1850/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /Retry Mistakes \(2\)/i })).toBeDefined();

    const moveWhite = screen.getByLabelText(/Move 1 White: e4/i);
    fireEvent.click(moveWhite);
    expect(onSelectMove).toHaveBeenCalledWith(0);
  });

  it('switches to Drills tab and renders DrillPanel', () => {
    render(<Sidebar {...defaultProps} />);

    fireEvent.click(screen.getByRole('tab', { name: /Drills/i }));
    expect(screen.getByRole('button', { name: /Start Due Drills/i })).toBeDefined();
  });

  it('switches to Tools tab and supports reset, multi-game PGN picker, depth slider, and threat toggle', () => {
    const onReset = vi.fn();
    const setEngineDepth = vi.fn();
    const onToggleThreat = vi.fn();
    const onSelectParsedPgnGames = vi.fn();

    render(
      <Sidebar
        {...defaultProps}
        onReset={onReset}
        setEngineDepth={setEngineDepth}
        onToggleThreat={onToggleThreat}
        onSelectParsedPgnGames={onSelectParsedPgnGames}
        parsedPgnGames={[
          {
            title: 'Carlsen vs Nakamura',
            headers: { White: 'Carlsen', Black: 'Nakamura', Result: '1-0' },
            startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
            moves: ['e4', 'e5'],
            finalFen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
            lastMove: { from: 'e7', to: 'e5' },
            result: '1-0',
          },
          {
            title: 'Nepo vs Ding',
            headers: { White: 'Nepo', Black: 'Ding', Result: '1/2-1/2' },
            startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
            moves: ['d4', 'd5'],
            finalFen: 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2',
            lastMove: { from: 'd7', to: 'd5' },
            result: '1/2-1/2',
          },
        ]}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: /Tools/i }));

    expect(screen.getByText(/Found 2 games/i)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Carlsen vs Nakamura/i }));
    expect(onSelectParsedPgnGames).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Reset board/i }));
    expect(onReset).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText(/^Engine Depth$/i), { target: { value: '20' } });
    expect(setEngineDepth).toHaveBeenCalledWith(20);

    fireEvent.click(screen.getByLabelText(/Show opponent threat arrow/i));
    expect(onToggleThreat).toHaveBeenCalledTimes(1);
  });
});
