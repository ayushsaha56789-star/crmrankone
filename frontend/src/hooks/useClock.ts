import { useEffect, useState } from 'react';

/**
 * The current time, refreshed on an interval and when the window regains focus.
 * Used for "today" boundaries, which must not change on every render.
 */
export function useClock(intervalMs = 5 * 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = setInterval(tick, intervalMs);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', tick);
    };
  }, [intervalMs]);
  return now;
}
