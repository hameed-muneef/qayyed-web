import { useEffect, useState } from 'react';
import type { Store } from '../../lib/storage';

/**
 * Read a store and re-render when it changes. Feature-local: another feature has its own copy, because a
 * feature never imports from another feature (docs/SHARED-CONTRACT.md).
 */
export function useStored<T>(store: Store<T>): T {
  const [value, setValue] = useState<T>(() => store.get());
  useEffect(() => store.subscribe(setValue), [store]);
  return value;
}
