import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { OpenAI } from 'openai';
import path from 'path';
import { fileURLToPath } from 'url';
import rateLimit from 'express-rate-limit';
import { COACH_SYSTEM_PROMPT, formatCoachRequest } from './coachPrompt.js';
import { ThinkFilter } from './thinkFilter.js';
import { SyncValidationError, closeSyncDb, readSyncState, writeSyncState } from './syncStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Groq is the default provider; any OpenAI-compatible endpoint works through AI_BASE_URL.
// OPENAI_API_KEY is still read as a fallback so existing setups keep their key.
const DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1';
const DEFAULT_MODEL = 'llama-3.3-70b-versatile';
const MAX_FEN_LENGTH = 200;
const MAX_MOVE_LENGTH = 20;
const AI_REQUEST_TIMEOUT_MS = 30_000;
const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

interface CoachStreamChunk {
  choices: Array<{ delta?: { content?: string | null } }>;
}

export interface CoachClient {
  chat: {
    completions: {
      create(
        body: {
          model: string;
          temperature: number;
          messages: Array<{ role: 'system' | 'user'; content: string }>;
          stream: true;
        },
        options?: { signal?: AbortSignal },
      ): Promise<AsyncIterable<CoachStreamChunk>>;
    };
  };
}

export interface CreateAppOptions {
  coachClient?: CoachClient | null;
  aiModel?: string;
  coachRateLimit?: number;
  syncRateLimit?: number;
  isProduction?: boolean;
  staticDir?: string;
  trustProxy?: boolean | number | string;
}

export function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return fallback;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function parseTrustProxy(value: string | undefined): boolean | number | string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === 'false' || trimmed === '0') return false;
  if (trimmed === 'true') return true;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createDefaultCoachClient(): CoachClient | null {
  const apiKey = process.env.GROQ_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim();
  const customBaseUrl = process.env.AI_BASE_URL?.trim();

  if (!apiKey && !customBaseUrl) {
    return null;
  }

  return new OpenAI({
    apiKey: apiKey || 'not-required',
    baseURL: customBaseUrl || DEFAULT_BASE_URL,
    timeout: AI_REQUEST_TIMEOUT_MS,
  });
}

function createRateLimiter(perMinute: number) {
  return rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests, please try again later.' },
  });
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production';
  const staticDir = options.staticDir ?? path.join(__dirname, '../dist');
  const aiModel = options.aiModel ?? (process.env.AI_MODEL?.trim() || DEFAULT_MODEL);
  const coachRateLimit = options.coachRateLimit ?? parsePositiveInt(process.env.COACH_RATE_LIMIT, 20);
  const syncRateLimit = options.syncRateLimit ?? parsePositiveInt(process.env.SYNC_RATE_LIMIT, 60);
  const trustProxy = options.trustProxy ?? parseTrustProxy(process.env.TRUST_PROXY);

  let coachClient: CoachClient | null | undefined = options.coachClient;
  const getCoachClient = (): CoachClient | null => {
    if (coachClient === undefined) {
      coachClient = createDefaultCoachClient();
    }
    return coachClient;
  };

  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // In production the frontend is served from this server, so CORS is only needed for local dev servers.
  if (!isProduction) {
    app.use(
      cors({
        origin: (origin, callback) => {
          if (!origin || LOCAL_ORIGIN_RE.test(origin)) {
            callback(null, true);
          } else {
            callback(null, false);
          }
        },
      }),
    );
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api/coach', createRateLimiter(coachRateLimit), express.json({ limit: '64kb' }));
  app.use('/api/sync', createRateLimiter(syncRateLimit), express.json({ limit: '1mb' }));

  app.post('/api/sync/pull', (req, res) => {
    try {
      const body = isPlainObject(req.body) ? req.body : {};
      const state = readSyncState(body.token);
      res.json({ state });
    } catch (error: unknown) {
      if (error instanceof SyncValidationError) {
        res.status(400).json({ error: error.message });
        return;
      }
      console.error('Sync pull error:', error instanceof Error ? error.message : 'Unknown error');
      res.status(500).json({ error: 'Sync storage failed' });
    }
  });

  app.post('/api/sync/push', (req, res) => {
    try {
      const body = isPlainObject(req.body) ? req.body : {};
      const state = writeSyncState(body.token, body.state);
      res.json({ state });
    } catch (error: unknown) {
      if (error instanceof SyncValidationError) {
        res.status(400).json({ error: error.message });
        return;
      }
      console.error('Sync push error:', error instanceof Error ? error.message : 'Unknown error');
      res.status(500).json({ error: 'Sync storage failed' });
    }
  });

  // AI Coaching endpoint
  app.post('/api/coach', async (req, res) => {
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object' });
      return;
    }

    const { fen, move } = req.body;

    if (
      typeof fen !== 'string' ||
      fen.trim().length === 0 ||
      fen.length > MAX_FEN_LENGTH ||
      typeof move !== 'string' ||
      move.trim().length === 0 ||
      move.length > MAX_MOVE_LENGTH
    ) {
      res.status(400).json({ error: 'Missing or invalid fen or move in request body' });
      return;
    }

    const client = getCoachClient();
    if (!client) {
      res.status(503).json({ error: 'AI coach is not configured on the server' });
      return;
    }

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.once('close', onClose);

    try {
      const promptBody = formatCoachRequest(req.body);
      const stream = await client.chat.completions.create(
        {
          model: aiModel,
          temperature: 0.3,
          messages: [
            { role: 'system', content: COACH_SYSTEM_PROMPT },
            {
              role: 'user',
              content: `Explain why Stockfish recommends this move.\n\n${promptBody}`,
            },
          ],
          stream: true,
        },
        { signal: abortController.signal },
      );

      if (abortController.signal.aborted || res.writableEnded || res.destroyed) {
        return;
      }

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');

      const filter = new ThinkFilter();

      for await (const chunk of stream) {
        if (abortController.signal.aborted || res.writableEnded || res.destroyed) {
          break;
        }
        const content = chunk.choices[0]?.delta?.content || '';
        if (!content) continue;
        const text = filter.push(content);
        if (text) res.write(text);
      }

      if (!abortController.signal.aborted && !res.writableEnded && !res.destroyed) {
        const rest = filter.flush();
        if (rest) res.write(rest);
        res.end();
      }
    } catch (error: unknown) {
      if (abortController.signal.aborted) {
        if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
        return;
      }

      const status = (error as { status?: unknown })?.status;
      console.error('AI API Error:', error instanceof Error ? error.message : 'Unknown error');
      if (res.headersSent) {
        if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
      } else if (status === 429) {
        res.status(429).json({ error: 'AI provider rate limit exceeded' });
      } else {
        res.status(502).json({ error: 'Failed to fetch AI feedback' });
      }
    } finally {
      res.off('close', onClose);
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Serve static files in production
  if (isProduction) {
    app.use(express.static(staticDir));
    app.get('*path', (_req, res) => {
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  // Return JSON errors for malformed/oversized payloads and unexpected failures
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }

    const type = (err as { type?: unknown })?.type;
    if (type === 'entity.too.large') {
      res.status(413).json({ error: 'Request payload is too large' });
      return;
    }
    if (type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request body' });
      return;
    }

    console.error('Unhandled server error:', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

const isMainModule =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === __filename;

if (isMainModule) {
  const port = parsePositiveInt(process.env.PORT, 3000);
  const app = createApp();
  const server = app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
  });

  const shutdown = () => {
    server.close(() => {
      closeSyncDb();
      process.exit(0);
    });
    setTimeout(() => {
      closeSyncDb();
      process.exit(1);
    }, 5_000).unref();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
