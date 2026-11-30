/**
 * Calls `callback` for a key once no call for that key came in for `waitMs`.
 * Keys don't delay each other.
 */
export function debouncePerKey<K>({
  callback,
  waitMs,
}: {
  callback: (key: K) => void;
  waitMs: number;
}): { call: (key: K) => void; cancelAll: () => void } {
  const timeoutsByKey = new Map<K, number>();
  return {
    call: (key) => {
      window.clearTimeout(timeoutsByKey.get(key));
      timeoutsByKey.set(
        key,
        window.setTimeout(() => {
          timeoutsByKey.delete(key);
          callback(key);
        }, waitMs),
      );
    },
    cancelAll: () => {
      for (const timeout of timeoutsByKey.values())
        window.clearTimeout(timeout);
      timeoutsByKey.clear();
    },
  };
}
