# Repository Guidelines

## Project Structure & Module Organization
`src/` contains the React + TypeScript frontend. Core UI lives in `App.tsx`, `Sidebar.tsx` (4-tab `Coach | Review | Drills | Tools` workspace), `CoachPanel.tsx`, `EvalGraph.tsx`, `DrillPanel.tsx`, `BoardControls.tsx`, `SessionTabs.tsx`, `SettingsSheet.tsx`, and `ShortcutsModal.tsx`. Application hooks live in `src/useEngineAnalysis.ts`, `src/useCoach.ts`, `src/useGameSessionSync.ts`, and `src/useBoardInteractions.ts`. Pure chess/coaching modules live in `src/engine.ts` (Stockfish 19 WASM + null-move threat probing), `src/gameReviewer.ts` (Multi-PV 2 full-game review), `src/chessInsights.ts` (deterministic motif detection, 9-tier move grading, phase accuracy, key moments), `src/drills.ts` (mistake extraction, SM-2 spaced repetition, starter tactics), `src/openings.ts` (ECO detection, book depth, book continuations), `src/sessions.ts` (session helpers, multi-game PGN parsing, non-destructive PV preview, annotated PGN export), `src/sounds.ts` (Web Audio synthesized sounds), `src/ai.ts`, and `src/sync.ts`.

`server/` contains the Express backend proxy in `server/index.ts`, adaptive multi-turn prompt building in `server/coachPrompt.ts`, SQLite sync persistence (sessions, drills, and preferences) in `server/syncStore.ts`, and the `<think>`-tag stream filter in `server/thinkFilter.ts`. `src/live/` is Live mode (watching a shared screen): framework-free modules (`boardFinder.ts`, `texturedBoardFinder.ts`, `recognizer.ts`, `tracker.ts`, `watcher.ts`, `position.ts`, `calibrations.ts`, `review.ts`, `applyPosition.ts`), the `LiveController` class (`controller.ts`), a thin hook (`useLiveController.ts`), and `LivePanel.tsx`. Static runtime assets, including Stockfish 19 WASM files and icons, live in `public/`. Build output goes to `dist/`. `scripts/` holds the Playwright smoke script for Live mode.

## Build, Test, and Development Commands
Use `npm install` to install dependencies.

- `npm run dev`: starts the Vite frontend.
- `npm run server`: starts the Express backend with `tsx watch`.
- `npm run dev:all`: runs frontend and backend together for normal local development.
- `npm run build`: type-checks and creates the production bundle in `dist/`.
- `npm run lint`: runs ESLint across the repository.
- `npm test`: runs the Vitest unit tests (`src/**/*.{test,spec}.{ts,tsx}` and `server/**/*.{test,spec}.{ts,tsx}`).
- `npm run preview`: serves the production build locally.

For Docker-based validation, use `docker-compose up --build`. The Docker image is only built and published for tagged commits (`git tag v0.2.0 && git push origin v0.2.0`); lint, tests and the build of every pull request run in `.github/workflows/ci.yml`.

## Coding Style & Naming Conventions
This repo uses TypeScript, React function components, and ES modules. Follow the existing code style: semicolons, single quotes, and 2-space indentation in new code. Use `PascalCase` for React components (`CoachPanel.tsx`), `camelCase` for functions and variables, and concise file names that match exported components. Keep shared logic out of JSX-heavy components when it improves readability. Run `npm run lint` before opening a PR.

## Testing Guidelines
Unit tests use Vitest and live next to the code (`src/App.test.tsx`, `src/Sidebar.test.tsx`, `src/chessInsights.test.ts`, `src/drills.test.ts`, `src/live/recognizer.test.ts`, `src/engine.test.ts`, `server/syncStore.test.ts`, ...); `src/live/testHelpers.ts` renders synthetic boards and fake screenshots. After big changes to Live mode also run `scripts/smoke-live.cjs` (Playwright, needs `npm run dev`; the file header explains it). CI runs lint, tests and the build on every pull request, so verify `npm run lint`, `npm test` and `npm run build` pass before submitting changes.

Live mode keeps all imperative state in `LiveController` (a plain class), not in React: the React side only subscribes to its state, which keeps the `react-hooks` lint rules happy. Positions read from the screen reach the app through `applyLivePosition`, which updates a game tab like a move played on the board. TypeScript here uses `erasableSyntaxOnly` and `verbatimModuleSyntax`, so use `import type` and avoid constructor parameter properties or enums.

## Commit & Pull Request Guidelines
Recent commit history uses short, imperative subjects such as `Update GitHub Actions workflow for multi-platform builds and latest tag` and `Fix npm install failure: downgrade vite...`. Follow that style: one-line summary, present tense, focused scope. PRs should include a brief description, linked issue if applicable, local verification steps, and screenshots or short recordings for UI changes.

## Security & Configuration Tips
Store secrets in `.env`; do not commit API keys. `GROQ_API_KEY` (Groq is the default provider; `OPENAI_API_KEY` works as a fallback) is required for backend coaching, while `AI_MODEL` and `AI_BASE_URL` are optional overrides.
