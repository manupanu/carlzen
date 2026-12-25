import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCoachFeedback, streamCoachExplanation, type CoachRequest } from './ai';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('getCoachFeedback / streamCoachExplanation', () => {
  it('flushes trailing multi-byte UTF-8 sequences and skips empty chunks', async () => {
    const encoded = new TextEncoder().encode('Play e4 — strong');
    // Split inside the 3-byte em-dash sequence (bytes 8..10)
    const part1 = encoded.slice(0, 9);
    const part2 = new Uint8Array(0);
    const part3 = encoded.slice(9);

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(part1);
        controller.enqueue(part2);
        controller.enqueue(part3);
        controller.close();
      },
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream, { status: 200 })));

    const chunks: string[] = [];
    await getCoachFeedback({ fen: 'fen', move: 'e4' }, (text) => chunks.push(text));
    expect(chunks.join('')).toBe('Play e4 — strong');
    expect(chunks.every((c) => c.length > 0)).toBe(true);
  });

  it('forwards all v2 coaching fields via streamCoachExplanation to POST /api/coach', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('Look for a knight fork.'));
            controller.close();
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const payload: CoachRequest = {
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      move: 'Nf3',
      moveUci: 'g1f3',
      evaluation: '+0.3',
      scoreCp: 30,
      engineDepth: 16,
      coachLevel: 'beginner',
      coachStyle: 'socratic',
      mode: 'hint',
      hintTier: 2,
      playedMove: 'Qh5',
      playedGrade: 'inaccuracy',
      lostPct: 12,
      opening: { eco: 'C20', name: "King's Pawn Game" },
      insights: {
        phase: 'opening',
        motifs: ['Attack on e5'],
        positionalFactors: ['Center control'],
        threat: 'Nc6',
      },
      question: 'Which piece should I develop?',
      conversation: [{ role: 'assistant', content: 'Focus on your kingside pieces.' }],
    };

    const chunks: string[] = [];
    await streamCoachExplanation(payload, (text) => chunks.push(text));

    expect(chunks.join('')).toBe('Look for a knight fork.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/coach');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual(payload);
  });

  it('reports rate-limit errors concisely via onChunk', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 429 })));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const chunks: string[] = [];
    await getCoachFeedback({ fen: 'fen', move: 'e4' }, (text) => chunks.push(text));
    expect(chunks[0]).toMatch(/too many requests/i);
    errSpy.mockRestore();
  });

  it('surfaces JSON error messages from failed responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Invalid mode in request body' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const chunks: string[] = [];
    await streamCoachExplanation({ fen: 'fen', move: 'e4' }, (text) => chunks.push(text));
    expect(chunks[0]).toContain('Invalid mode in request body');
    errSpy.mockRestore();
  });

  it('exits quietly when aborted', async () => {
    const abortErr = new DOMException('Aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortErr));
    const chunks: string[] = [];
    await getCoachFeedback({ fen: 'fen', move: 'e4' }, (text) => chunks.push(text));
    expect(chunks).toEqual([]);
  });
});
