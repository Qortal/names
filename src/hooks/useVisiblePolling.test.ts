import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useVisiblePolling } from './useVisiblePolling';

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    value: state,
    configurable: true,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('useVisiblePolling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setVisibility('visible');
  });
  afterEach(() => vi.useRealTimers());

  it('runs at once, then on the interval, and stops while the tab is hidden', async () => {
    const task = vi.fn(async () => {});
    renderHook(() => useVisiblePolling(task, 1000));
    expect(task).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(task).toHaveBeenCalledTimes(2);

    act(() => setVisibility('hidden'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(task).toHaveBeenCalledTimes(2);

    // Overdue when it comes back, so it runs immediately.
    await act(async () => {
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(task).toHaveBeenCalledTimes(3);
  });

  it('waits out the rest of the interval when the tab comes back early', async () => {
    const task = vi.fn(async () => {});
    renderHook(() => useVisiblePolling(task, 1000));
    act(() => setVisibility('hidden'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    await act(async () => {
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(599);
    });
    expect(task).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('backs off after failures and waits for the first tick when not immediate', async () => {
    const task = vi.fn(async () => {
      throw new Error('node down');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderHook(() => useVisiblePolling(task, 1000, true, { immediate: false }));
    expect(task).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(task).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1999);
    });
    expect(task).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(task).toHaveBeenCalledTimes(2);
    // Capped at 8x: 4 s, then 8 s, then 8 s again.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(task).toHaveBeenCalledTimes(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
    expect(task).toHaveBeenCalledTimes(4);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
    expect(task).toHaveBeenCalledTimes(5);
  });

  it('never fires early on an interval too long for a timer', async () => {
    const task = vi.fn(async () => {});
    renderHook(() => useVisiblePolling(task, Number.MAX_SAFE_INTEGER));
    expect(task).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('does not reset the timer when the task function changes', async () => {
    const first = vi.fn(async () => {});
    const second = vi.fn(async () => {});
    const { rerender } = renderHook(
      ({ task }) => useVisiblePolling(task, 1000),
      { initialProps: { task: first } }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    rerender({ task: second });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('does nothing while disabled', async () => {
    const task = vi.fn();
    renderHook(() => useVisiblePolling(task, 1000, false));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(task).not.toHaveBeenCalled();
  });

  it('tries again sooner than that when told to', async () => {
    let down = true;
    const task = vi.fn(async () => {
      if (down) throw new Error('node down');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderHook(() => useVisiblePolling(task, 1000, true, { retryMs: 100 }));
    const runsAfter = async (ms: number) => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
      return task.mock.calls.length;
    };
    expect(await runsAfter(99)).toBe(1);
    expect(await runsAfter(1)).toBe(2);
    // Each failure doubles the wait.
    expect(await runsAfter(199)).toBe(2);
    expect(await runsAfter(1)).toBe(3);
    down = false;
    expect(await runsAfter(400)).toBe(4);
    // Working again: back to the interval.
    expect(await runsAfter(999)).toBe(4);
    expect(await runsAfter(1)).toBe(5);
  });
});
