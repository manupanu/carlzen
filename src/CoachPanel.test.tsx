// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { CoachPanel } from './CoachPanel';

afterEach(() => {
  cleanup();
});

describe('CoachPanel', () => {
  const defaultProps = {
    evaluation: '+0.45',
    bestMoveSAN: 'Nf3',
    coachAdvice: 'Develop the knight towards the center.',
    isCoaching: false,
    isAnalyzing: false,
    analysisStatus: '',
    analysisProgress: 100,
    analysisProgressLabel: 'Depth 18 / 18',
    isEngineReady: true,
    gameStatus: '',
    makeBestMove: vi.fn(),
    isAiSummaryEnabled: true,
    engineLines: [
      { rank: 1, evalStr: '+0.5', sanMoves: ['Nf3', 'd5'], uciMove: 'g1f3' },
      { rank: 2, evalStr: '+0.3', sanMoves: ['e4', 'e5'], uciMove: 'e2e4' },
    ],
    onPlayMoveUCI: vi.fn(),
  };

  it('renders loading state when engine is not ready', () => {
    render(<CoachPanel {...defaultProps} isEngineReady={false} />);
    expect(screen.getByText(/Loading Stockfish 19/i)).toBeDefined();
  });

  it('renders evaluation, best move, and triggers makeBestMove on button click', () => {
    const makeBestMove = vi.fn();
    render(<CoachPanel {...defaultProps} makeBestMove={makeBestMove} />);

    expect(screen.getByText(/Evaluation: \+0.45/i)).toBeDefined();
    expect(screen.getByText('Nf3')).toBeDefined();

    const playBtn = screen.getByRole('button', { name: /Play Best Move/i });
    fireEvent.click(playBtn);
    expect(makeBestMove).toHaveBeenCalledTimes(1);
  });

  it('renders top engine lines and allows playing them', () => {
    const onPlayMoveUCI = vi.fn();
    render(<CoachPanel {...defaultProps} onPlayMoveUCI={onPlayMoveUCI} />);

    const variationBtn = screen.getByTitle('Play Nf3');
    fireEvent.click(variationBtn);
    expect(onPlayMoveUCI).toHaveBeenCalledWith('g1f3');
  });

  it('renders AI advice when enabled', () => {
    render(<CoachPanel {...defaultProps} isAiSummaryEnabled={true} coachAdvice="Control the center with Nf3." />);
    expect(screen.getByText('Control the center with Nf3.')).toBeDefined();
  });

  it('renders checkmate status banner when game is over', () => {
    render(<CoachPanel {...defaultProps} gameStatus="checkmate" />);
    expect(screen.getByText(/Checkmate/i)).toBeDefined();
    expect(screen.getByText(/Game over — reset or load a new position/i)).toBeDefined();
  });

  it('hides empty AI advice box and disables invalid variation rows', () => {
    const { container } = render(
      <CoachPanel
        {...defaultProps}
        coachAdvice=""
        isCoaching={false}
        engineLines={[{ rank: 1, evalStr: '+0.2', sanMoves: ['(none)'], uciMove: '' }]}
      />
    );
    expect(container.querySelector('.ai-advice-container')).toBeNull();
    const btn = container.querySelector('.engine-variation-row') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });
});
