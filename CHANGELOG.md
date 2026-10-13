# Changelog

## Unreleased

### Added
- **Full Game Review & Evaluation Graph.** One-click "Analyze Game" runs Stockfish across the full game move history,
  grading each move (best, good, inaccuracy, mistake, blunder) and plotting an interactive SVG evaluation graph with
  accuracy breakdowns for White and Black, jump-to-move clicks, and blunder/mistake markers.
- **Play vs. Computer mode.** Switch between Analysis, Play as White, and Play as Black. CarlZen automatically plays
  its reply move at your selected Stockfish Elo strength or full strength, with 2-ply undo to step back moves.
- **Opening Explorer & ECO Classification.** Automatic recognition of chess openings and variations by ECO code
  (e.g., *B90: Sicilian Defense, Najdorf Variation*) displayed above the board and in move history.
- **Captured pieces & material balance.** Real-time display of captured pieces and point advantage badges (+1, +3, ...)
  above and below the board matching player perspective and board orientation.
- **Component unit test suite.** Added test coverage for `CoachPanel`, `Sidebar`, and `PromotionModal` using React Testing Library in Vitest.

### Changed
- **Decomposed `App.tsx`.** Split monolithic state into focused custom hooks (`useEngineAnalysis`, `useCoach`, `useGameSessionSync`, and `useBoardInteractions`) reducing `App.tsx` from over 1,750 lines down to ~780 lines.
- **Simpler, calmer look.** Flat dark surfaces replace the glass panels, gradients and glow; one accent colour,
  sentence-case labels and plainer text. The sidebar now starts with the coach (best move shown large, with the
  explanation below), then Watch Screen and the position; the depth and Elo sliders sit in a collapsed "Engine
  settings" row that shows their current values. The board gets more room (slim evaluation bar, pill tabs,
  quieter Copy FEN / Copy PGN buttons), and on phones the board has no extra padding.
- **The AI coach uses Groq by default** (`llama-3.3-70b-versatile` at `https://api.groq.com/openai/v1`). Set
  `GROQ_API_KEY`; `OPENAI_API_KEY` is still read as a fallback. To keep using OpenAI set `AI_BASE_URL` to
  `https://api.openai.com/v1` and `AI_MODEL` (for example `gpt-4o`).
- **Better move explanations.** The coach is now given facts worked out from the position (who moves, what the
  move does, what it newly attacks, material, the opponent's best reply, how much worse the next best move is,
  the evaluation in words) and a stricter prompt asking for the main idea, the opponent's answer and why the
  alternatives are worse, in 3-4 sentences without engine jargon.
- The Docker image workflow now only runs for tagged commits (`v*`); it no longer builds on pushes to `main`
  or on pull requests (lint, tests and the build still run for those in the CI workflow). `latest` is set by
  stable tags, not by `main`.

## 0.1.0

### Added
- **Live mode (Watch Screen).** Share a window with a game and CarlZen follows it: the board is found
  automatically (flat-coloured and textured wood/marble boards), the pieces are learned from the first
  starting position and remembered per board style, White or Black at the bottom is detected continuously,
  and a mouse cursor, highlights and coordinates on the board are handled. Moves are recorded in the active
  game tab; stepping back or forward on screen maps to undo and redo.
- **Move grades.** Moves are graded best, good, inaccuracy, mistake or blunder by the win chance they gave
  away. Shown in the Live panel and as `?!`, `?`, `??` in the move history, saved with the game and kept by
  the sync server.
- **Elo strength setting** next to the depth slider (`UCI_Elo`, 1320 to 3190, far right is full strength).
- **Engine watchdog.** Stockfish is restarted if it stops answering or crashes, and the lost search resumes.
- Vitest test runner with unit tests for the live core, the engine and the sync server; CI workflow that
  runs lint, tests and the build; Playwright smoke script for Live mode (`scripts/smoke-live.cjs`).

### Changed
- **Stockfish 18 is replaced by Stockfish 19** (single-threaded lite WASM). Its network is 1 MiB instead of
  11 MiB, so the WASM shrinks from 7.3 MB to 1.8 MB (asm fallback 10.5 MB to 3.1 MB) and the offline cache
  from 17.7 MB to 5.2 MB. The chosen moves matched on the positions compared, but the smaller network can
  evaluate very sharp positions differently from the full-size engine.
- While a screen is followed, AI coaching requests wait until a position has stayed for two seconds.

### Fixed
- Duplicate arrows on the board (and the resulting React key warning) when lines left over from the previous
  position repeated a move.
- Session updates that changed nothing no longer bump the session timestamp (and no longer trigger syncing).
- README: clone URL and a dead screenshot placeholder.
