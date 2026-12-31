import { useEffect, useRef } from 'react';

interface Options {
  /** Run once as soon as the hook mounts (default true). */
  immediate?: boolean;
  /** The wait after a first failure (default: twice the interval). */
  retryMs?: number;
  /** Something else to run for: a change starts over. */
  resetKey?: unknown;
}

/**
 * setTimeout keeps its delay in a signed 32-bit integer, and a longer delay
 * fires at once, so no wait may be longer than this (about 24.8 days).
 */
const MAX_DELAY_MS = 2_147_483_647;
/** The longest wait after failures, in intervals. */
const MAX_BACKOFF = 8;

function isVisible(): boolean {
  return (
    typeof document === 'undefined' || document.visibilityState === 'visible'
  );
}

/**
 * Runs `task` every `intervalMs` while the tab is visible. A hidden tab
 * stops the timer; coming back runs the task at once if it is overdue. Each
 * failure in a row doubles the wait, up to 8 intervals. A new `task` function
 * never resets the timer.
 */
export function useVisiblePolling(
  task: () => Promise<unknown> | unknown,
  intervalMs: number,
  enabled = true,
  { immediate = true, retryMs = 2 * intervalMs, resetKey }: Options = {}
): void {
  const taskRef = useRef(task);
  useEffect(() => {
    taskRef.current = task;
  }, [task]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let failures = 0;
    let lastRun = immediate ? 0 : Date.now();

    const wait = () =>
      failures === 0
        ? intervalMs
        : Math.min(retryMs * 2 ** (failures - 1), intervalMs * MAX_BACKOFF);
    const schedule = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(tick, Math.min(Math.max(0, delay), MAX_DELAY_MS));
    };
    const tick = async () => {
      if (disposed || !isVisible()) return;
      lastRun = Date.now();
      try {
        await taskRef.current();
        failures = 0;
      } catch (error) {
        failures += 1;
        console.error(error);
      }
      if (!disposed && isVisible()) schedule(wait());
    };
    const onVisibility = () => {
      if (!isVisible()) {
        clearTimeout(timer);
        return;
      }
      schedule(wait() - (Date.now() - lastRun));
    };

    document.addEventListener('visibilitychange', onVisibility);
    if (immediate) void tick();
    else schedule(intervalMs);
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [intervalMs, enabled, immediate, retryMs, resetKey]);
}
