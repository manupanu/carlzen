import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createApp, parsePositiveInt, parseTrustProxy, type CoachClient } from './index';
import { closeSyncDb } from './syncStore';

const dir = mkdtempSync(path.join(tmpdir(), 'carlzen-api-'));
process.env.SYNC_DB_PATH = path.join(dir, 'sync.db');
writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><body>SPA</body></html>');

const servers: Server[] = [];

async function startServer(app: ReturnType<typeof createApp>): Promise<string> {
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

afterAll(() => {
  closeSyncDb();
  rmSync(dir, { recursive: true, force: true });
});

describe('server config helpers', () => {
  it('parses positive integers safely', () => {
    expect(parsePositiveInt('42', 10)).toBe(42);
    expect(parsePositiveInt('0', 10)).toBe(10);
    expect(parsePositiveInt('-5', 10)).toBe(10);
    expect(parsePositiveInt('3.5', 10)).toBe(10);
    expect(parsePositiveInt('abc', 10)).toBe(10);
    expect(parsePositiveInt(undefined, 10)).toBe(10);
  });

  it('parses trust proxy values safely', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('0')).toBe(false);
    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('loopback')).toBe('loopback');
  });
});

describe('HTTP server', () => {
  it('serves /api/health with security headers and hides x-powered-by', async () => {
    const base = await startServer(createApp({ isProduction: true, staticDir: dir, coachClient: null }));
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('x-powered-by')).toBeNull();
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('restricts dev CORS to localhost origins', async () => {
    const base = await startServer(createApp({ isProduction: false, coachClient: null }));
    const allowed = await fetch(`${base}/api/health`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');

    const denied = await fetch(`${base}/api/health`, {
      headers: { Origin: 'https://evil.example' },
    });
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('returns JSON 404 for unknown /api routes even in production SPA mode', async () => {
    const base = await startServer(createApp({ isProduction: true, staticDir: dir, coachClient: null }));
    const apiRes = await fetch(`${base}/api/does-not-exist`);
    expect(apiRes.status).toBe(404);
    expect(await apiRes.json()).toEqual({ error: 'Not found' });

    const spaRes = await fetch(`${base}/some/route`);
    expect(spaRes.status).toBe(200);
    expect(await spaRes.text()).toContain('SPA');
  });

  it('returns JSON errors for malformed JSON and oversized /api/coach payloads', async () => {
    const base = await startServer(createApp({ coachClient: null }));
    const badJson = await fetch(`${base}/api/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid',
    });
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toEqual({ error: 'Invalid JSON request body' });

    const tooLarge = await fetch(`${base}/api/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: 'F', move: 'e4', pad: 'x'.repeat(70_000) }),
    });
    expect(tooLarge.status).toBe(413);
    expect(await tooLarge.json()).toEqual({ error: 'Request payload is too large' });
  });

  it('validates /api/coach input and returns 503 when unconfigured', async () => {
    const base = await startServer(createApp({ coachClient: null }));
    const noBody = await fetch(`${base}/api/coach`, { method: 'POST' });
    expect(noBody.status).toBe(400);

    const badTypes = await fetch(`${base}/api/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: 123, move: 'e4' }),
    });
    expect(badTypes.status).toBe(400);

    const unconfigured = await fetch(`${base}/api/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', move: 'e4' }),
    });
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toEqual({ error: 'AI coach is not configured on the server' });
  });

  it('validates v2 optional /api/coach fields and forwards multi-turn messages to CoachClient', async () => {
    let capturedMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
    const capturingClient: CoachClient = {
      chat: {
        completions: {
          async create(body) {
            capturedMessages = body.messages;
            async function* gen() {
              yield { choices: [{ delta: { content: 'Because Nf3 develops with tempo.' } }] };
            }
            return gen();
          },
        },
      },
    };
    const base = await startServer(createApp({ coachClient: capturingClient, coachRateLimit: 50 }));
    const validFen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

    const invalidCases = [
      { fen: validFen, move: 'Nf3', conversation: 'not-an-array' },
      { fen: validFen, move: 'Nf3', question: 12345 },
      { fen: validFen, move: 'Nf3', coachLevel: 'grandmaster' },
      { fen: validFen, move: 'Nf3', coachStyle: 'angry' },
      { fen: validFen, move: 'Nf3', mode: 'cheat' },
      { fen: validFen, move: 'Nf3', hintTier: 4 },
      { fen: validFen, move: 'Nf3', playedGrade: 'horrible' },
      { fen: validFen, move: 'Nf3', opening: 'C20' },
      { fen: validFen, move: 'Nf3', insights: ['fork'] },
    ];

    for (const payload of invalidCases) {
      const res = await fetch(`${base}/api/coach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(400);
    }

    const v2Res = await fetch(`${base}/api/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen: validFen,
        move: 'Nf3',
        coachLevel: 'beginner',
        coachStyle: 'encouraging',
        mode: 'followup',
        playedMove: 'Qh5',
        playedGrade: 'missed_win',
        lostPct: 22,
        opening: { eco: 'C20', name: "King's Pawn Game" },
        insights: { phase: 'opening', motifs: ['Attack on e5'], threat: 'Nc6' },
        question: 'Why not Qh5?',
        conversation: [{ role: 'assistant', content: 'Nf3 develops and attacks e5.' }],
      }),
    });

    expect(v2Res.status).toBe(200);
    expect(await v2Res.text()).toBe('Because Nf3 develops with tempo.');
    expect(capturedMessages).toHaveLength(4);
    expect(capturedMessages[0].role).toBe('system');
    expect(capturedMessages[0].content).toMatch(/beginner/i);
    expect(capturedMessages[0].content).toMatch(/encouraging/i);
    expect(capturedMessages[1].role).toBe('user');
    expect(capturedMessages[1].content).toContain('Played move grade: missed_win');
    expect(capturedMessages[2]).toEqual({ role: 'assistant', content: 'Nf3 develops and attacks e5.' });
    expect(capturedMessages[3]).toEqual({ role: 'user', content: 'Why not Qh5?' });
  });

  it('streams filtered /api/coach replies and hides upstream error details', async () => {
    const streamingClient: CoachClient = {
      chat: {
        completions: {
          async create() {
            async function* gen() {
              yield { choices: [{ delta: { content: 'Great <thi' } }] };
              yield { choices: [{ delta: { content: 'nk>hidden</think>move!' } }] };
            }
            return gen();
          },
        },
      },
    };
    const base = await startServer(createApp({ coachClient: streamingClient }));
    const res = await fetch(`${base}/api/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', move: 'e4' }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache, no-transform');
    expect(res.headers.get('x-accel-buffering')).toBe('no');
    expect(await res.text()).toBe('Great move!');

    const failingClient: CoachClient = {
      chat: {
        completions: {
          async create() {
            throw Object.assign(new Error('secret key sk-123 failed'), { status: 500 });
          },
        },
      },
    };
    const failBase = await startServer(createApp({ coachClient: failingClient }));
    const failRes = await fetch(`${failBase}/api/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', move: 'e4' }),
    });
    expect(failRes.status).toBe(502);
    expect(await failRes.json()).toEqual({ error: 'Failed to fetch AI feedback' });

    const rateLimitedClient: CoachClient = {
      chat: {
        completions: {
          async create() {
            throw Object.assign(new Error('provider limit'), { status: 429 });
          },
        },
      },
    };
    const rlBase = await startServer(createApp({ coachClient: rateLimitedClient }));
    const rlRes = await fetch(`${rlBase}/api/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', move: 'e4' }),
    });
    expect(rlRes.status).toBe(429);
    expect(await rlRes.json()).toEqual({ error: 'AI provider rate limit exceeded' });
  });

  it('aborts upstream coach stream when the client disconnects', async () => {
    let aborted = false;
    let markAborted!: () => void;
    const wasAborted = new Promise<void>((resolve) => {
      markAborted = resolve;
    });

    const slowClient: CoachClient = {
      chat: {
        completions: {
          async create(_body, options) {
            options?.signal?.addEventListener('abort', () => {
              aborted = true;
              markAborted();
            });
            async function* gen() {
              yield { choices: [{ delta: { content: 'start ' } }] };
              await new Promise((resolve) => setTimeout(resolve, 2_000));
              yield { choices: [{ delta: { content: 'never' } }] };
            }
            return gen();
          },
        },
      },
    };

    const base = await startServer(createApp({ coachClient: slowClient }));
    const controller = new AbortController();
    const res = await fetch(`${base}/api/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', move: 'e4' }),
      signal: controller.signal,
    });
    const reader = res.body!.getReader();
    await reader.read();
    controller.abort();
    await reader.cancel().catch(() => {});

    await Promise.race([
      wasAborted,
      new Promise((_, reject) => setTimeout(() => reject(new Error('abort did not fire')), 1_000)),
    ]);
    expect(aborted).toBe(true);
  });

  it('round-trips /api/sync and rate limits with JSON 429', async () => {
    const base = await startServer(createApp({ coachClient: null, syncRateLimit: 2 }));
    const token = 'api-sync-token-0123456789';
    const state = {
      activeSessionId: 's1',
      updatedAt: 1000,
      sessions: [
        {
          id: 's1',
          name: 'Game 1',
          fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          orientation: 'white',
          undoStack: [],
          redoStack: [],
          lastMove: null,
          updatedAt: 1000,
        },
      ],
    };
    const pushRes = await fetch(`${base}/api/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, state }),
    });
    expect(pushRes.status).toBe(200);
    expect(await pushRes.json()).toEqual({ state });

    const pullRes = await fetch(`${base}/api/sync/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    expect(pullRes.status).toBe(200);
    expect(await pullRes.json()).toEqual({ state });

    const limitedRes = await fetch(`${base}/api/sync/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    expect(limitedRes.status).toBe(429);
    expect(await limitedRes.json()).toEqual({ error: 'Too many requests, please try again later.' });
  });

  it('round-trips v2 /api/sync state with drills and preferences', async () => {
    const base = await startServer(createApp({ coachClient: null, syncRateLimit: 10 }));
    const token = 'api-sync-v2-token-0123456789';
    const state = {
      activeSessionId: 's1',
      updatedAt: 2000,
      sessions: [
        {
          id: 's1',
          name: 'Game 1',
          fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          orientation: 'white',
          undoStack: [
            {
              fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
              san: 'e4',
              review: { grade: 'brilliant', lostPct: 0, bestSan: 'e4', motifs: ['sacrifice'] },
            },
          ],
          redoStack: [],
          lastMove: { from: 'e2', to: 'e4' },
          updatedAt: 2000,
        },
      ],
      drills: [
        {
          id: 'd1',
          fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          bestUci: 'e2e4',
          bestSan: 'e4',
          playedSan: 'h3',
          grade: 'mistake',
          motifs: ['development'],
          phase: 'opening',
          openingName: 'Start',
          sourceSessionName: 'Game 1',
          createdAt: 1500,
          nextReviewAt: 2500,
          intervalDays: 1,
          ease: 2.5,
          reps: 1,
          lapses: 0,
          lastResult: 'solved',
        },
      ],
      preferences: {
        coachLevel: 'advanced',
        coachStyle: 'socratic',
        boardTheme: 'walnut',
        soundEnabled: false,
        showThreat: true,
      },
    };

    const pushRes = await fetch(`${base}/api/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, state }),
    });
    expect(pushRes.status).toBe(200);
    expect(await pushRes.json()).toEqual({ state });

    const pullRes = await fetch(`${base}/api/sync/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    expect(pullRes.status).toBe(200);
    expect(await pullRes.json()).toEqual({ state });
  });

  it('returns 400 for invalid sync requests and 500 without leaking paths on storage errors', async () => {
    const base = await startServer(createApp({ coachClient: null }));
    const badToken = await fetch(`${base}/api/sync/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'short' }),
    });
    expect(badToken.status).toBe(400);
    expect(await badToken.json()).toEqual({ error: 'Sync token must be at least 16 characters.' });

    const prev = process.env.SYNC_DB_PATH;
    const badFile = path.join(dir, 'index.html', 'cannot-open.db');
    try {
      process.env.SYNC_DB_PATH = badFile;
      const errRes = await fetch(`${base}/api/sync/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'valid-sync-token-0123456789' }),
      });
      expect(errRes.status).toBe(500);
      const body = (await errRes.json()) as { error: string };
      expect(body).toEqual({ error: 'Sync storage failed' });
      expect(body.error).not.toContain(dir);
    } finally {
      process.env.SYNC_DB_PATH = prev;
    }
  });
});
