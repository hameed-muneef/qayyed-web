/** Reading a store inside a screen: one value, one writer, and a subscription so two cards never disagree. */

import { useCallback, useEffect, useState } from 'react';
import type { Store } from '../../lib/storage';

export function useStored<T>(store: Store<T>): readonly [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => store.get());

  useEffect(() => {
    setValue(store.get());
    return store.subscribe(setValue);
  }, [store]);

  const write = useCallback(
    (next: T) => {
      store.set(next);
      setValue(store.get());
    },
    [store],
  );

  return [value, write] as const;
}

/** A clock the screen can read: the lock countdown and the "how old is this backup" line both need one. */
export function useNow(intervalMs = 1_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const handle = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(handle);
  }, [intervalMs]);
  return now;
}
