import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCoachFeedback } from './ai';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('getCoachFeedback', () => {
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

  it('reports rate-limit errors concisely via onChunk', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 429 })));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const chunks: string[] = [];
    await getCoachFeedback({ fen: 'fen', move: 'e4' }, (text) => chunks.push(text));
    expect(chunks[0]).toMatch(/too many requests/i);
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
