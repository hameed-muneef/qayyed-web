import { Suspense } from 'react';
import { Home, PieChart, Settings, Users, Wallet } from 'lucide-react';
import { t } from '../i18n';
import { NAV_ROUTES, routeFor, type NavIcon } from './routes';
import { Link, useRouter } from './router';
import './shell.css';

const ICONS: Record<NavIcon, typeof Home> = {
  home: Home,
  cashbook: Wallet,
  budgets: PieChart,
  debts: Users,
  settings: Settings,
};

export function AppShell() {
  const { path } = useRouter();
  const route = routeFor(path);
  const Screen = route.component;

  return (
    <div className="qy-shell">
      <a className="qy-skip" href="#main">
        {t('common.skipToContent')}
      </a>

      <header className="qy-topbar">
        <div className="qy-topbar__brand">
          <span>{t('app.name')}</span>
        </div>
        <span className="qy-topbar__title">{t(route.titleKey)}</span>
      </header>

      <main id="main" className="qy-main" tabIndex={-1}>
        <Suspense fallback={<p className="qy-muted">{t('common.loading')}</p>}>
          <Screen />
        </Suspense>
      </main>

      <nav className="qy-nav" aria-label={t('nav.label')}>
        {NAV_ROUTES.map((item) => {
          const Icon = ICONS[item.nav?.icon ?? 'home'];
          const current = item.path === path;
          return (
            <Link
              key={item.path}
              to={item.path}
              className="qy-nav__item"
              aria-current={current ? 'page' : undefined}
            >
              <span className="qy-nav__pill">
                <Icon size={20} aria-hidden="true" />
              </span>
              <span>{t(item.nav?.labelKey ?? 'nav.home')}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
