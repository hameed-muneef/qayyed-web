import { useLayoutEffect } from 'react';
import { useRouter } from './router';
import { bookIdentity } from '../features/settings/public';

/**
 * A fresh install opens the first run, not an empty home.
 *
 * The completion marker is the book's own name: the first run saves the identity and the kind of book in one call
 * (`setBookIdentity`), so a book that has never been named has never been through it. Two routes are left alone —
 * the first-run screen itself, so the flow can finish, and every other screen, because a deep link into a feature
 * with an empty book is a screen the app already draws rather than a first run. A book that has a name is never
 * sent back.
 *
 * The redirect runs in a layout effect, before the browser paints, so a fresh install never shows the home for a
 * frame and then jumps.
 */
export function FirstRunRedirect(): null {
  const { path, navigate } = useRouter();

  useLayoutEffect(() => {
    if (path !== '/') return;
    if (bookIdentity().named) return;
    navigate('/onboarding', { replace: true });
  }, [path, navigate]);

  return null;
}
