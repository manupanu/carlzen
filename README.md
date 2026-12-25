# ♟️ CarlZen

**CarlZen** is a calm, AI-powered chess coaching application designed to help players understand the "why" behind every move. It combines local **Stockfish 19 (WASM)** analysis, deterministic chess motif detection, spaced-repetition tactical drills, and adaptive AI coaching via **Groq** (or any OpenAI-compatible provider).

## ✨ Features

- **Calm 4-Tab Coaching Workspace** (`Coach` | `Review` | `Drills` | `Tools`):
  - **Adaptive Conversational AI Coach (`Coach`)**: Streaming, engine-grounded explanations calibrated by skill level (`Beginner` / `Club` / `Advanced`) and coaching style (`Direct` / `Socratic` / `Encouraging`), with review-aware blunder explanations, 4 contextual quick prompts, multi-turn follow-up Q&A, clickable opening book continuations, and grounded **Concept Chips** (tactics, positional factors, and threats that highlight squares on hover).
  - **Interactive Non-Destructive Line Preview**: Click any move token in Top Engine Lines (Multi-PV 1–3) to preview that variation on the board with a slim `←` / `→` / `Play` / `Exit` strip without mutating your game history.
  - **9-Tier Game Review (`Review`)**: Multi-PV game review with `Book`, `Brilliant (!!)`, `Great (!)`, `Best`, `Good`, `Inaccuracy (?!)`, `Mistake (?)`, `Blunder (??)`, and `Missed Win (✕)` grades, destination-square board badges, SVG evaluation curve, Opening/Middlegame/Endgame phase breakdown, estimated performance Elo, Key Moments navigation (`[` / `]`), and annotated PGN export.
  - **Active Mistake Drills & Spaced-Repetition Deck (`Drills`)**: Retry mistakes from any reviewed game directly on the board or train your persistent, synced Mistake Deck (SM-2 scheduling, starter tactical drills, weakness profile filters, 3-tier progressive hints, and 1-click `Ask Coach Why`).
  - **Tools (`Tools`)**: Multi-line FEN/PGN importer with header parsing, auto-named game tabs, and multi-game picker; **Watch Screen** live board capture; and engine depth, Elo strength, and opponent threat controls.
- **Tactile Board Craft**:
  - **Numeric Eval Bar Pill** & toggleable **Opponent Threat Arrow (`T`)** using null-move probing.
  - **Spoiler-Free Play-vs-Computer Mode**: Hides engine arrows and lines, adds 3-tier progressive hints (`H`), and shows a 1-click `Review This Game` banner on game over.
  - **4 Board Themes** (`Classic Sage`, `Walnut`, `Slate`, `Ocean`), synthesized **Web Audio chess sounds** (`M` to mute), and a full **Keyboard Shortcuts** modal (`?`).
- **Watch Your Screen (Live Mode)**: Share a window or tab showing any chess site and CarlZen follows every move in real time (see [Live mode](#-live-mode-watch-your-screen)).
- **Local Persistence & Cross-Device Sync**: Sessions, Mistake Deck drills, and coaching preferences save to `localStorage` and optionally sync across devices via SQLite.

## 🚀 Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v22 or higher recommended)
- A [Groq API key](https://console.groq.com/keys) (free tier available), or a key for any OpenAI-compatible provider

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/manupanu/carlzen.git
   cd carlzen
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   Create a `.env` file in the root directory (or copy from `.env.example`):
   ```bash
   cp .env.example .env
   ```
   Open `.env` and add your API key and optionally configure the model and endpoint:
   ```env
   GROQ_API_KEY=your_api_key_here

   # Optional: override the model (default: llama-3.3-70b-versatile)
   # AI_MODEL=llama-3.3-70b-versatile

   # Optional: use another OpenAI-compatible provider (default: Groq)
   # AI_BASE_URL=https://api.openai.com/v1
   ```
   `NODE_ENV` is managed by Docker/your run mode and should not be added to `.env`.

4. **Run the application:**
   To run both the frontend development server and the backend proxy:
   ```bash
   npm run dev:all
   ```

5. **Optional: enable cross-device sync**
   Open Settings (`⚙`) in the sidebar header and enter the same sync token (at least 16 characters) on each device. The backend stores your sessions, drills, and preferences in a local SQLite database and syncs the newest saved state.

6. **Build for production:**
   ```bash
   npm run build
   ```

## 📺 Live Mode (Watch Your Screen)

Live mode reads the position from a shared screen and feeds it into the active game tab, so the engine, evaluation bar, arrows, move history, move grades, concept chips, and AI coach all work on the game you are looking at.

1. Open the **Tools** tab in the sidebar, expand **Watch Screen**, and press **Share screen**, then pick the window (or browser tab) that shows your game.
2. The board is found automatically, whatever the site, colours or size, and found again if it moves or is resized. The first time a board in the starting position is on screen, CarlZen learns what its pieces look like; each board style is remembered, so switching sites or themes needs nothing. Whether White or Black is at the bottom is detected continuously.
3. Play or step through the game. A move on screen is recorded as a move in the game tab; stepping back or forward through a game maps to undo and redo; jumping to another position or game starts the tab's history over.

**Requirements.** A desktop browser (Chrome, Edge or Firefox) and a secure context: `https://` or `http://localhost`. When CarlZen is deployed on another machine it must be served over HTTPS (for example behind a reverse proxy), otherwise the browser does not allow screen capture. On Linux with Wayland you need an xdg-desktop-portal backend for your desktop and PipeWire; the browser then shows its normal share picker. Keep the CarlZen window visible next to your game, because browsers slow hidden pages down (CarlZen warns when it is hidden).

**Boards.** Boards with flat-coloured squares are found by their two alternating colours; boards with textured squares (wood, marble) are found by the brightness edges between squares, and moderate grain is read correctly. A mouse cursor over the board, highlighted squares, coordinates inside the squares and compressed video are handled.

**If something looks wrong.** Tick **Debug** to see what was read in every square (squares that look like nothing known are tinted red), use **Find board** to search again, **Select board** to draw the board by hand when it cannot be found, **Calibrate now** to learn the pieces from a starting position, and **Save snapshot** to download the board image and the reading for a bug report.

While a screen is followed, the AI coach waits until a position has stayed on the board for two seconds before it is explained, so stepping through a game does not send a request per move.

## 🐳 Docker Deployment

For easy deployment, you can use Docker and Docker Compose. This setup bundles the React frontend and the Express backend proxy into a single container.

### Using Docker Compose

1. **Set your API key** in a `.env` file:
   ```env
   GROQ_API_KEY=your_api_key_here

   # Optional: override the model (default: llama-3.3-70b-versatile)
   # AI_MODEL=llama-3.3-70b-versatile

   # Optional: use another OpenAI-compatible provider (default: Groq)
   # AI_BASE_URL=https://api.openai.com/v1
   ```
   `NODE_ENV` is handled by Docker/your runtime and should not be set in this file.

2. **Run with Docker Compose:**
   ```bash
   docker-compose up -d --build
   ```
   The app will be available at `http://localhost:8080`. Live mode needs a secure context: `localhost` works, a remote host needs HTTPS.

### Manual Docker Build

1. **Build the image:**
   ```bash
   docker build -t carlzen .
   ```

2. **Run the container:**
   ```bash
   docker run -d -p 8080:3000 -e GROQ_API_KEY=your_api_key_here carlzen
   ```

## 🛠️ Tech Stack

- **Frontend**: React 19 + TypeScript + Vite
- **Backend Proxy**: Node.js + Express + SQLite (Handles secure AI API requests and cross-device sync)
- **Chess Logic**: [chess.js](https://github.com/jhlywa/chess.js)
- **Board UI**: [react-chessboard](https://github.com/Clariity/react-chessboard)
- **Chess Engine**: [Stockfish 19 (WASM)](https://github.com/official-stockfish/Stockfish)
- **AI Feedback**: [Groq](https://groq.com/) by default, any OpenAI-compatible API works
- **Audio**: Zero-dependency Web Audio API synthesized chess sounds
- **Tests**: [Vitest](https://vitest.dev/) + Testing Library

## 🧪 Development

```bash
npm run lint     # ESLint
npm test         # unit tests (Vitest)
npm run build    # type-check and production bundle
```

`scripts/smoke-live.cjs` is a short Playwright smoke test of Live mode for after big changes (see the header of the file; `TEXTURED=1` runs it with a wooden board). CI (`.github/workflows/ci.yml`) runs lint, tests and the build on every pull request.

Stockfish is bundled as the single-threaded "lite" WebAssembly build (version 19, GPL-3.0, see `public/stockfish-COPYING.txt`). It uses a small 1 MiB network, which keeps the download light; deep analysis of very sharp positions can differ from the full-size engine.

## 📜 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
