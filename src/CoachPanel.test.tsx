// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { CoachPanel } from './CoachPanel';
import type { PositionInsights } from './chessInsights';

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
      { rank: 1, evalStr: '+0.5', sanMoves: ['Nf3', 'd5'], uciMove: 'g1f3', pvUci: ['g1f3', 'd7d5'] },
      { rank: 2, evalStr: '+0.3', sanMoves: ['e4', 'e5'], uciMove: 'e2e4', pvUci: ['e2e4', 'e7e5'] },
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

  it('renders inline persona controls and notifies on level and style selection', () => {
    const onCoachLevelChange = vi.fn();
    const onCoachStyleChange = vi.fn();
    render(
      <CoachPanel
        {...defaultProps}
        coachLevel="club"
        onCoachLevelChange={onCoachLevelChange}
        coachStyle="direct"
        onCoachStyleChange={onCoachStyleChange}
      />
    );

    const clubBtn = screen.getByRole('button', { name: 'Club' });
    expect(clubBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Beginner' }));
    expect(onCoachLevelChange).toHaveBeenCalledWith('beginner');

    fireEvent.click(screen.getByRole('button', { name: 'Socratic' }));
    expect(onCoachStyleChange).toHaveBeenCalledWith('socratic');
  });

  it('renders review verdict banner when playedReview is provided', () => {
    render(
      <CoachPanel
        {...defaultProps}
        playedReview={{
          san: 'h6',
          review: { grade: 'mistake', lostPct: 18, bestSan: 'Nf6' },
        }}
      />
    );

    expect(screen.getByText('Mistake (−18%) · Best was Nf6')).toBeDefined();
  });

  it('renders concept chips and threat chip and highlights squares on hover/focus/blur', () => {
    const onHighlightSquares = vi.fn();
    const insights: PositionInsights = {
      phase: 'middlegame',
      motifs: [
        {
          id: 'fork',
          label: 'Knight Fork on c7',
          category: 'tactic',
          squares: ['b5', 'c7', 'e8', 'a8'],
          description: 'Nxc7+ forks the King on e8 and Rook on a8.',
        },
      ],
      positionalSummary: [],
      hangingPieces: [],
    };

    render(
      <CoachPanel
        {...defaultProps}
        insights={insights}
        threatSan="Qxf2#"
        onHighlightSquares={onHighlightSquares}
      />
    );

    expect(screen.getByText('Threat: Qxf2#')).toBeDefined();
    const chip = screen.getByRole('button', { name: 'Knight Fork on c7' });
    expect(chip.getAttribute('title')).toBe('Nxc7+ forks the King on e8 and Rook on a8.');

    fireEvent.mouseEnter(chip);
    expect(onHighlightSquares).toHaveBeenCalledWith(['b5', 'c7', 'e8', 'a8']);

    fireEvent.mouseLeave(chip);
    expect(onHighlightSquares).toHaveBeenCalledWith([]);

    fireEvent.focus(chip);
    expect(onHighlightSquares).toHaveBeenCalledWith(['b5', 'c7', 'e8', 'a8']);

    fireEvent.blur(chip);
    expect(onHighlightSquares).toHaveBeenLastCalledWith([]);
  });

  it('renders clickable book continuations', () => {
    const onPlayBookMove = vi.fn();
    render(
      <CoachPanel
        {...defaultProps}
        bookContinuations={[
          { san: 'Bc4', eco: 'C50', name: 'Italian Game' },
          { san: 'Bb5', eco: 'C60', name: 'Ruy Lopez' },
        ]}
        onPlayBookMove={onPlayBookMove}
      />
    );

    const italianBtn = screen.getByTitle('C50: Italian Game');
    fireEvent.click(italianBtn);
    expect(onPlayBookMove).toHaveBeenCalledWith('Bc4');
  });

  it('renders explorable Multi-PV tokens, highlights active preview, and triggers callbacks', () => {
    const onPreviewVariation = vi.fn();
    const onPlayMoveUCI = vi.fn();

    render(
      <CoachPanel
        {...defaultProps}
        onPreviewVariation={onPreviewVariation}
        onPlayMoveUCI={onPlayMoveUCI}
        activePreview={{ lineIndex: 0, plyIndex: 1 }}
      />
    );

    const tokens = screen.getAllByRole('button', { name: /^(Nf3|d5|e4|e5)$/ });
    expect(tokens).toHaveLength(4);

    const d5Token = screen.getByRole('button', { name: 'd5' });
    expect(d5Token.className).toContain('pv-move-token');
    expect(d5Token.className).toContain('active');
    expect(d5Token.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(d5Token);
    expect(onPreviewVariation).toHaveBeenCalledWith(['g1f3', 'd7d5'], 1);

    const playFirstBtn = screen.getByRole('button', { name: 'Play Nf3' });
    fireEvent.click(playFirstBtn);
    expect(onPlayMoveUCI).toHaveBeenCalledWith('g1f3');
  });

  it('renders conversational coach thread, quick prompt chips, and follow-up input', () => {
    const onAskFollowUp = vi.fn();
    render(
      <CoachPanel
        {...defaultProps}
        coachMessages={[
          { id: 'm1', role: 'assistant', content: 'Nf3 develops with tempo.', mode: 'explain' },
          { id: 'm2', role: 'user', content: 'Best plan?', mode: 'followup' },
        ]}
        onAskFollowUp={onAskFollowUp}
      />
    );

    expect(screen.getByRole('log', { name: /Coach conversation/i })).toBeDefined();
    expect(screen.getByText('Nf3 develops with tempo.')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Why not my move?' }));
    expect(onAskFollowUp).toHaveBeenCalledWith('Why not my move?');

    const input = screen.getByPlaceholderText('Ask CarlZen...') as HTMLInputElement;
    const sendBtn = screen.getByRole('button', { name: 'Send question' }) as HTMLButtonElement;
    expect(sendBtn.disabled).toBe(true);

    fireEvent.change(input, { target: { value: 'What about d4?' } });
    expect(sendBtn.disabled).toBe(false);

    fireEvent.submit(input.closest('form')!);
    expect(onAskFollowUp).toHaveBeenCalledWith('What about d4?');
    expect(input.value).toBe('');
  });

  it('disables follow-up prompts and input while coaching is streaming', () => {
    const onAskFollowUp = vi.fn();
    render(
      <CoachPanel
        {...defaultProps}
        isCoaching={true}
        coachMessages={[{ id: 'm1', role: 'user', content: 'Best plan?' }]}
        onAskFollowUp={onAskFollowUp}
      />
    );

    const quickBtn = screen.getByRole('button', { name: 'Best plan?' }) as HTMLButtonElement;
    const input = screen.getByPlaceholderText('Ask CarlZen...') as HTMLInputElement;
    expect(quickBtn.disabled).toBe(true);
    expect(input.disabled).toBe(true);
  });

  it('hides engine spoilers and shows progressive hint strip when hideEngineLines is true', () => {
    const onRequestHint = vi.fn();
    render(
      <CoachPanel
        {...defaultProps}
        hideEngineLines={true}
        onRequestHint={onRequestHint}
        hintTier={1}
      />
    );

    expect(screen.queryByText(/Best move:/i)).toBeNull();
    expect(screen.queryByText(/Top Engine Lines/i)).toBeNull();

    const ideaBtn = screen.getByRole('button', { name: 'Idea' });
    const pieceSquareBtn = screen.getByRole('button', { name: 'Piece & Square' });
    const showMoveBtn = screen.getByRole('button', { name: 'Show Move' });

    expect(ideaBtn.getAttribute('aria-pressed')).toBe('true');
    expect(pieceSquareBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(pieceSquareBtn);
    expect(onRequestHint).toHaveBeenCalledWith(2);

    fireEvent.click(showMoveBtn);
    expect(onRequestHint).toHaveBeenCalledWith(3);
  });

  it('displays progressive hint reply even when isAiSummaryEnabled is false in spoiler-free mode', () => {
    render(
      <CoachPanel
        {...defaultProps}
        isAiSummaryEnabled={false}
        hideEngineLines={true}
        onRequestHint={vi.fn()}
        hintTier={1}
        coachAdvice=""
        coachMessages={[
          {
            id: 'hint-1',
            role: 'assistant',
            content: 'Look for a knight fork targeting the king and rook.',
            mode: 'hint',
          },
        ]}
      />
    );

    expect(screen.queryByText(/Best move:/i)).toBeNull();
    expect(screen.getByText('Look for a knight fork targeting the king and rook.')).toBeDefined();
  });
});
