// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useGameSessionSync, type UseGameSessionSyncOptions } from './useGameSessionSync';
import { START_FEN, createSession, parsePgnGames } from './sessions';
import { STARTER_DRILLS, type DrillItem } from './drills';
import type { CoachPreferences, SyncState } from './sync';

vi.mock('./sync', () => ({
  pullSyncState: vi.fn(),
  pushSyncState: vi.fn(),
}));

import { pullSyncState, pushSyncState } from './sync';

const TOKEN = 'valid-sync-token-123456';

const DEFAULT_PREFS: CoachPreferences = {
  coachLevel: 'club',
  coachStyle: 'direct',
  boardTheme: 'sage',
  soundEnabled: true,
  showThreat: false,
};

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

    // Without drills/preferences options, pushed state omits those keys
    const pushedState = vi.mocked(pushSyncState).mock.calls[0][1];
    expect('drills' in pushedState).toBe(false);
    expect('preferences' in pushedState).toBe(false);

    await act(async () => {
      result.current.setSyncToken('');
    });
    await act(async () => {
      vi.advanceTimersByTime(10);
    });
    expect(result.current.syncStatus).toMatch(/disabled/i);
  });

  it('pushes drills and preferences when provided and triggers debounced sync on local changes', async () => {
    vi.mocked(pullSyncState).mockResolvedValue(null);
    vi.mocked(pushSyncState).mockImplementation(async (_token, state) => state);

    const initialDrills: DrillItem[] = [STARTER_DRILLS[0]];
    const { result, rerender } = renderHook(
      (opts: UseGameSessionSyncOptions) => useGameSessionSync(true, opts),
      {
        initialProps: {
          drills: initialDrills,
          preferences: DEFAULT_PREFS,
        },
      }
    );

    await act(async () => {
      result.current.setSyncToken(TOKEN);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(pushSyncState).toHaveBeenCalled();
    expect(vi.mocked(pushSyncState).mock.calls[0][1]).toMatchObject({
      drills: initialDrills,
      preferences: DEFAULT_PREFS,
    });

    vi.mocked(pullSyncState).mockClear();
    vi.mocked(pushSyncState).mockClear();

    // Update preferences locally -> triggers debounced sync with updated preferences
    const updatedPrefs: CoachPreferences = { ...DEFAULT_PREFS, boardTheme: 'walnut', showThreat: true };
    act(() => {
      rerender({ drills: initialDrills, preferences: updatedPrefs });
    });

    await act(async () => {
      vi.advanceTimersByTime(850);
    });
    expect(pushSyncState).toHaveBeenCalledTimes(1);
    expect(vi.mocked(pushSyncState).mock.calls[0][1].preferences).toEqual(updatedPrefs);

    vi.mocked(pullSyncState).mockClear();
    vi.mocked(pushSyncState).mockClear();

    // Update drills locally -> triggers debounced sync with updated drills
    const updatedDrills: DrillItem[] = [STARTER_DRILLS[0], STARTER_DRILLS[1]];
    act(() => {
      rerender({ drills: updatedDrills, preferences: updatedPrefs });
    });

    await act(async () => {
      vi.advanceTimersByTime(850);
    });
    expect(pushSyncState).toHaveBeenCalledTimes(1);
    expect(vi.mocked(pushSyncState).mock.calls[0][1].drills).toEqual(updatedDrills);
  });

  it('invokes onMergeRemoteDrills and onApplyRemotePreferences on fresh pull and respects stale-pull guard', async () => {
    const remoteDrills: DrillItem[] = [STARTER_DRILLS[2]];
    const remotePrefs: CoachPreferences = {
      coachLevel: 'advanced',
      coachStyle: 'socratic',
      boardTheme: 'ocean',
      soundEnabled: false,
      showThreat: true,
    };
    const onMergeRemoteDrills = vi.fn();
    const onApplyRemotePreferences = vi.fn();

    const remoteTime = Date.now() + 5000;
    vi.mocked(pullSyncState).mockResolvedValueOnce({
      sessions: [createSession('Remote Game', { id: 'r1', fen: START_FEN, updatedAt: remoteTime })],
      activeSessionId: 'r1',
      updatedAt: remoteTime,
      drills: remoteDrills,
      preferences: remotePrefs,
    });
    vi.mocked(pushSyncState).mockImplementation(async (_token, state) => state);

    const { result, rerender } = renderHook(
      (opts: UseGameSessionSyncOptions) => useGameSessionSync(true, opts),
      {
        initialProps: {
          drills: [] as DrillItem[],
          preferences: DEFAULT_PREFS,
          onMergeRemoteDrills,
          onApplyRemotePreferences,
        },
      }
    );

    await act(async () => {
      result.current.setSyncToken(TOKEN);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(onMergeRemoteDrills).toHaveBeenCalledWith(remoteDrills);
    expect(onApplyRemotePreferences).toHaveBeenCalledWith(remotePrefs);

    // Applying exact remote values back into props must NOT trigger a spurious echo re-push
    vi.mocked(pullSyncState).mockClear();
    vi.mocked(pushSyncState).mockClear();
    act(() => {
      rerender({
        drills: remoteDrills,
        preferences: remotePrefs,
        onMergeRemoteDrills,
        onApplyRemotePreferences,
      });
    });
    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    expect(pushSyncState).not.toHaveBeenCalled();

    // Now test stale-pull guard: a remote response older than local state must NOT invoke callbacks
    onMergeRemoteDrills.mockClear();
    onApplyRemotePreferences.mockClear();

    let resolveStalePull!: (state: SyncState | null) => void;
    vi.mocked(pullSyncState).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStalePull = resolve;
        })
    );

    act(() => {
      void result.current.syncNow();
    });

    // Local edit occurs while pull is in flight
    act(() => {
      vi.advanceTimersByTime(1000);
      result.current.handleRenameTab(result.current.sessions[0].id, 'Newer Local');
    });
    const staleTimestamp = result.current.documentUpdatedAt - 500;

    await act(async () => {
      resolveStalePull({
        sessions: [createSession('Stale', { id: 's1', fen: START_FEN, updatedAt: staleTimestamp })],
        activeSessionId: 's1',
        updatedAt: staleTimestamp,
        drills: [STARTER_DRILLS[3]],
        preferences: DEFAULT_PREFS,
      });
    });

    expect(onMergeRemoteDrills).not.toHaveBeenCalled();
    expect(onApplyRemotePreferences).not.toHaveBeenCalled();
  });

  it('loadParsedPgnGames names tabs from White vs Black or Event and replaces trivial tab vs appends to non-trivial tabs', () => {
    const pgnText = [
      '[Event "World Championship"]',
      '[White "Carlsen"]',
      '[Black "Caruana"]',
      '',
      '1. e4 e5 2. Nf3 Nc6 1-0',
      '',
      '[Event "Club Rapid Round 3"]',
      '[White "?"]',
      '[Black "?"]',
      '',
      '1. d4 d5 2. c4 *',
    ].join('\n');

    const games = parsePgnGames(pgnText);
    expect(games).toHaveLength(2);

    const { result } = renderHook(() => useGameSessionSync(true));

    // Empty array is a safe no-op
    const initialId = result.current.sessions[0].id;
    act(() => {
      result.current.loadParsedPgnGames([]);
    });
    expect(result.current.sessions).toHaveLength(1);
    expect(result.current.sessions[0].id).toBe(initialId);

    // Loading into untouched trivial Game 1 replaces it with the parsed games
    act(() => {
      result.current.loadParsedPgnGames(games);
    });
    expect(result.current.sessions).toHaveLength(2);
    expect(result.current.sessions[0].name).toBe('Carlsen vs Caruana');
    expect(result.current.sessions[0].undoStack.map((e) => e.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(result.current.sessions[0].lastMove).toEqual({ from: 'b8', to: 'c6' });
    expect(result.current.sessions[1].name).toBe('Club Rapid Round 3');
    expect(result.current.sessions[1].undoStack.map((e) => e.san)).toEqual(['d4', 'd5', 'c4']);
    expect(result.current.activeSessionId).toBe(result.current.sessions[0].id);

    // Loading another game into non-trivial sessions appends without losing existing tabs
    const extraGames = parsePgnGames('[White "Kasparov"]\n[Black "Topalov"]\n\n1. e4 d6');
    act(() => {
      result.current.loadParsedPgnGames(extraGames);
    });
    expect(result.current.sessions).toHaveLength(3);
    expect(result.current.sessions[2].name).toBe('Kasparov vs Topalov');
    expect(result.current.activeSessionId).toBe(result.current.sessions[2].id);
  });
});
