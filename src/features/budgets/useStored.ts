import { useEffect, useState } from 'react';
import type { Store } from '../../lib/storage';

/** Read a store and re-render on change. Feature-local copy: a feature never imports from another feature. */
export function useStored<T>(store: Store<T>): T {
  const [value, setValue] = useState<T>(() => store.get());
  useEffect(() => store.subscribe(setValue), [store]);
  return value;
}
