// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Sidebar } from './Sidebar';

afterEach(() => {
  cleanup();
});

describe('Sidebar', () => {
  const defaultCoachProps = {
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

  const defaultProps = {
    fenInput: '',
    setFenInput: vi.fn(),
    onReset: vi.fn(),
    onOpenSettings: vi.fn(),
    fenError: '',
    moveHistory: ['e4', 'e5', 'Nf3', 'Nc6'],
    activeMoveIndex: 3,
    onSelectMove: vi.fn(),
    moveReviews: [
      { grade: 'best' as const, lostPct: 0 },
      { grade: 'best' as const, lostPct: 0 },
      { grade: 'good' as const, lostPct: 3 },
      { grade: 'inaccuracy' as const, lostPct: 8 },
    ],
    evalScores: [{ cp: 20 }, { cp: 25 }, { cp: 20 }, { cp: 30 }, { cp: 15 }],
    opening: { eco: 'C44', name: "King's Knight Opening" },
    onAnalyzeGame: vi.fn(),
    isAnalyzingGame: false,
    reviewProgress: null,
    onCancelAnalysis: vi.fn(),
    engineDepth: 18,
    setEngineDepth: vi.fn(),
    engineElo: null,
    setEngineElo: vi.fn(),
    eloRange: { min: 1320, max: 3190 },
    aiCoachEnabled: true,
    setAiCoachEnabled: vi.fn(),
    coachProps: defaultCoachProps,
  };

  it('renders title, opening information, and move history', () => {
    render(<Sidebar {...defaultProps} />);

    expect(screen.getByText('CarlZen')).toBeDefined();
    expect(screen.getByText("King's Knight Opening")).toBeDefined();
    expect(screen.getByText('C44')).toBeDefined();
    expect(screen.getByText('1.')).toBeDefined();
    expect(screen.getAllByText('e4').length).toBeGreaterThan(0);
    expect(screen.getByText('e5')).toBeDefined();
  });

  it('allows clicking a move in move history to jump to it', () => {
    const onSelectMove = vi.fn();
    render(<Sidebar {...defaultProps} onSelectMove={onSelectMove} />);

    const moveWhite = screen.getByTitle('Jump to e4');
    fireEvent.click(moveWhite);
    expect(onSelectMove).toHaveBeenCalledWith(0);
  });

  it('calls onOpenSettings when settings gear is clicked', () => {
    const onOpenSettings = vi.fn();
    render(<Sidebar {...defaultProps} onOpenSettings={onOpenSettings} />);

    const settingsBtn = screen.getByRole('button', { name: /Open settings/i });
    fireEvent.click(settingsBtn);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('calls onReset when reset button is clicked', () => {
    const onReset = vi.fn();
    render(<Sidebar {...defaultProps} onReset={onReset} />);

    const resetBtn = screen.getByRole('button', { name: /Reset board/i });
    fireEvent.click(resetBtn);
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('toggles AI coach checkbox', () => {
    const setAiCoachEnabled = vi.fn();
    render(<Sidebar {...defaultProps} setAiCoachEnabled={setAiCoachEnabled} />);

    const toggle = screen.getByLabelText(/Enable AI Coach advice/i);
    fireEvent.click(toggle);
    expect(setAiCoachEnabled).toHaveBeenCalledWith(false);
  });

  it('changes engine depth slider', () => {
    const setEngineDepth = vi.fn();
    render(<Sidebar {...defaultProps} setEngineDepth={setEngineDepth} />);

    const depthSlider = screen.getByLabelText(/^Engine Depth$/i);
    fireEvent.change(depthSlider, { target: { value: '20' } });
    expect(setEngineDepth).toHaveBeenCalledWith(20);
  });
});
