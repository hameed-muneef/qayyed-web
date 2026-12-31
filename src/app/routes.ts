import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { StringKey } from '../i18n';

export type RoutePath =
  | '/'
  | '/cashbook'
  | '/budgets'
  | '/debts'
  | '/ask'
  | '/settings'
  | '/settings/backup'
  | '/settings/audit'
  | '/help'
  | '/onboarding';

export type NavIcon = 'home' | 'cashbook' | 'budgets' | 'debts' | 'settings';

export interface RouteDef {
  readonly path: RoutePath;
  readonly titleKey: StringKey;
  readonly component: LazyExoticComponent<ComponentType>;
  /** Present only for the five bottom-nav destinations. */
  readonly nav?: { readonly labelKey: StringKey; readonly icon: NavIcon; readonly order: number };
  /** The screen this one was opened from, so the bar can offer a way back instead of the brand mark. */
  readonly parent?: RoutePath;
}

/**
 * The route table. It is a shared contract: a feature worker replaces what is inside its screen module,
 * not the path, the export name, or the nav entry.
 */
export const ROUTES: readonly RouteDef[] = [
  {
    path: '/',
    titleKey: 'home.title',
    component: lazy(() => import('../features/home')),
    nav: { labelKey: 'nav.home', icon: 'home', order: 0 },
  },
  {
    path: '/debts',
    titleKey: 'debts.title',
    component: lazy(() => import('../features/debts')),
    nav: { labelKey: 'nav.debts', icon: 'debts', order: 1 },
  },
  {
    path: '/cashbook',
    titleKey: 'cashbook.title',
    component: lazy(() => import('../features/cashbook')),
    nav: { labelKey: 'nav.cashbook', icon: 'cashbook', order: 2 },
  },
  {
    path: '/budgets',
    titleKey: 'budgets.title',
    component: lazy(() => import('../features/budgets')),
    nav: { labelKey: 'nav.budgets', icon: 'budgets', order: 3 },
  },
  {
    path: '/ask',
    titleKey: 'ask.title',
    component: lazy(() => import('../features/ask')),
    parent: '/',
  },
  {
    path: '/settings',
    titleKey: 'settings.title',
    component: lazy(() => import('../features/settings')),
    nav: { labelKey: 'nav.settings', icon: 'settings', order: 4 },
  },
  {
    path: '/settings/backup',
    titleKey: 'backup.title',
    component: lazy(() => import('../features/backup')),
    parent: '/settings',
  },
  {
    path: '/help',
    titleKey: 'help.title',
    component: lazy(() => import('../features/help')),
    parent: '/settings',
  },
  {
    path: '/settings/audit',
    titleKey: 'audit.title',
    component: lazy(() => import('../features/audit')),
    parent: '/settings',
  },
  {
    path: '/onboarding',
    titleKey: 'onboarding.title',
    component: lazy(() => import('../features/onboarding')),
  },
];

export const NAV_ROUTES: readonly RouteDef[] = ROUTES.filter((route) => route.nav !== undefined).sort(
  (a, b) => (a.nav?.order ?? 0) - (b.nav?.order ?? 0),
);

export function routeFor(path: RoutePath): RouteDef {
  const found = ROUTES.find((route) => route.path === path);
  if (found === undefined) throw new Error('no route for path: ' + path);
  return found;
}
