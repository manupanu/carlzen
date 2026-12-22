// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useGameSessionSync } from './useGameSessionSync';
import { START_FEN, createSession } from './sessions';
import type { SyncState } from './sync';

vi.mock('./sync', () => ({
  pullSyncState: vi.fn(),
  pushSyncState: vi.fn(),
}));

import { pullSyncState, pushSyncState } from './sync';

const TOKEN = 'valid-sync-token-123456';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.mocked(pullSyncState).mockReset();
  vi.mocked(pushSyncState).mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useGameSessionSync', () => {
  it('rejects invalid backup JSON without overwriting existing sessions', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useGameSessionSync(true));
    const originalId = result.current.sessions[0].id;

    const badFile = { text: async () => JSON.stringify({ unrelated: true }) } as unknown as File;
    await act(async () => {
      await result.current.handleImportSessions(badFile);
    });

    expect(result.current.sessions[0].id).toBe(originalId);
    expect(result.current.syncStatus).toMatch(/import failed/i);
    errSpy.mockRestore();
  });

  it('does not overwrite a newer local edit with a stale pull response and avoids overlapping syncs', async () => {
    let resolvePull!: (state: SyncState | null) => void;
    vi.mocked(pullSyncState).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePull = resolve;
        })
    );
    vi.mocked(pushSyncState).mockImplementation(async (_token, state) => state);

    const { result } = renderHook(() => useGameSessionSync(true));

    act(() => {
      result.current.setSyncToken(TOKEN);
    });
    // Trigger initial sync (in flight)
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(pullSyncState).toHaveBeenCalledTimes(1);

    // Calling syncNow again while in flight should be a no-op
    await act(async () => {
      await result.current.syncNow();
    });
    expect(pullSyncState).toHaveBeenCalledTimes(1);

    // User makes a newer local edit while pull is in flight
    act(() => {
      vi.advanceTimersByTime(500);
      result.current.handleRenameTab(result.current.sessions[0].id, 'Local Title');
    });
    const localUpdatedAt = result.current.documentUpdatedAt;
    const staleRemoteTime = localUpdatedAt - 200;

    await act(async () => {
      resolvePull({
        sessions: [createSession('Remote Title', { id: 'remote-1', fen: START_FEN, updatedAt: staleRemoteTime })],
        activeSessionId: 'remote-1',
        updatedAt: staleRemoteTime,
      });
    });

    expect(result.current.sessions[0].name).toBe('Local Title');
  });

  it('debounces sync after local edits and resets status when token is cleared', async () => {
    vi.mocked(pullSyncState).mockResolvedValue(null);
    vi.mocked(pushSyncState).mockImplementation(async (_token, state) => state);

    const { result } = renderHook(() => useGameSessionSync(true));

    await act(async () => {
      result.current.setSyncToken(TOKEN);
    });
    await act(async () => {
      await Promise.resolve();
    });
    vi.mocked(pullSyncState).mockClear();
    vi.mocked(pushSyncState).mockClear();

    act(() => {
      result.current.handleRenameTab(result.current.sessions[0].id, 'Updated');
    });
    expect(pullSyncState).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(850);
    });
    expect(pullSyncState).toHaveBeenCalledTimes(1);
    expect(pushSyncState).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.setSyncToken('');
    });
    await act(async () => {
      vi.advanceTimersByTime(10);
    });
    expect(result.current.syncStatus).toMatch(/disabled/i);
  });
});
