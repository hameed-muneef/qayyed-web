/**
 * More / Settings Hub ("المزيد"):
 * Clean, zero-duplication command center organizing:
 *  1. Top bar with instant Business / Personal mode switcher
 *  2. Active Book summary card with embedded multi-book switcher & 3 live status shortcuts
 *  3. 3-card Quick Tools row (Backup, Reports Center, Audit Log)
 *  4. 4 clear category tabs (الكل | الدفتر والتذكير | المالية | الأمان والمظهر)
 *  5. Streamlined, easy-to-understand settings cards & quiet app footer
 */

import { useEffect, useState } from 'react';
import {
  Bell,
  Database,
  FileOutput,
  History,
  Lock,
  ShieldCheck,
  Store,
  User,
  HelpCircle,
} from 'lucide-react';
import { Link, useRouter } from '../../app/router';
import { BookSwitcher } from '../../components/BookSwitcher';
import { UnifiedExportSheet } from '../../components/report/UnifiedExportSheet';
import { quickSwitchMode } from '../../lib/books';
import { backupStateStore, staleness } from '../backup/state';
import { currencyFlag, fullCurrencyName } from '../cashbook/flags';
import { applyFontScale } from './font';
import { useStored } from './hooks';
import { LockGate } from './lock';
import { baseCurrencyOf } from './rules';
import { BusinessSection } from './sections/business';
import { CurrenciesSection } from './sections/currencies';
import { RatesSection } from './sections/rates';
import { ReminderSection } from './sections/reminder';
import { SecuritySection } from './sections/security';
import { VoiceSettingsSection } from './sections/voice';
import { businessStore, prefsStore } from './store';
import './settings.css';

type SettingsTab = 'all' | 'core' | 'finance' | 'security';

const TABS: readonly { readonly id: SettingsTab; readonly label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'core', label: 'الدفتر والتذكير' },
  { id: 'finance', label: 'المالية' },
  { id: 'security', label: 'الأمان والصوت' },
];

export default function SettingsScreen() {
  const { navigate } = useRouter();
  const [prefs] = useStored(prefsStore);
  const [profile] = useStored(businessStore);
  const [backupState] = useStored(backupStateStore);

  const [tab, setTab] = useState<SettingsTab>('all');
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    applyFontScale(prefs.fontScale);
  }, [prefs.fontScale]);

  const showToast = (text: string): void => {
    setToast(text);
    window.setTimeout(() => setToast(null), 3200);
  };

  const handleQuickMode = (target: 'business' | 'personal'): void => {
    if (prefs.mode === target) return;
    const res = quickSwitchMode(target, {
      name: profile.name,
      mode: prefs.mode,
      country: profile.country,
      currency: baseCurrencyOf(profile),
      createdAt: profile.createdAt,
    });
    if (res.changed) {
      showToast(
        target === 'personal'
          ? 'تم التبديل إلى الوضع الشخصي (دفتر مستقل).'
          : 'تم التبديل إلى الوضع التجاري (دفتر مستقل).',
      );
    }
  };

  const jumpToSection = (targetTab: SettingsTab, anchorId: string): void => {
    setTab(targetTab);
    window.requestAnimationFrame(() => {
      document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const activeCurrency = baseCurrencyOf(profile);
  const backupStale = staleness(backupState, Date.now());
  const backupLabel =
    backupStale.level === 'ok'
      ? 'محدّث'
      : backupStale.level === 'due'
        ? `منذ ${backupStale.days ?? 0} أيام`
        : backupStale.level === 'overdue'
          ? 'متأخر'
          : 'لم يُنسخ';

  const hasPin = prefs.pin !== null;
  const reminderActive = prefs.reminder.enabled;

  const showCore = tab === 'all' || tab === 'core';
  const showFinance = tab === 'all' || tab === 'finance';
  const showSecurity = tab === 'all' || tab === 'security';

  return (
    <LockGate>
      <div className="qy-more" data-testid="settings-screen">
        {/* 1. Clean Top Bar + Instant Mode Switcher */}
        <header className="qy-more__topbar">
          <h1 className="qy-more__title">المزيد</h1>

          <div
            className="qy-more__mode-switch"
            role="group"
            aria-label="تبديل سريع بين الوضع التجاري والشخصي"
          >
            <button
              type="button"
              className="qy-more__mode-btn"
              aria-pressed={prefs.mode === 'business'}
              data-testid="settings-mode-business"
              onClick={() => handleQuickMode('business')}
            >
              <Store size={14} aria-hidden="true" />
              <span>تجاري</span>
            </button>
            <button
              type="button"
              className="qy-more__mode-btn"
              aria-pressed={prefs.mode === 'personal'}
              data-testid="settings-mode-personal"
              onClick={() => handleQuickMode('personal')}
            >
              <User size={14} aria-hidden="true" />
              <span>شخصي</span>
            </button>
          </div>
        </header>

        {toast !== null ? (
          <p className="qy-more__toast" role="status">
            {toast}
          </p>
        ) : null}

        {/* 2. Active Book Summary & Live Status Card */}
        <section className="qy-more__hero" aria-label="الدفتر النشط وحالته">
          <div className="qy-more__hero-top">
            <div className="qy-more__identity">
              <span className="qy-more__badge-ico" aria-hidden="true">
                {prefs.mode === 'personal' ? <User size={20} /> : <Store size={20} />}
              </span>
              <div className="qy-more__id-text">
                <strong className="qy-more__book-name">
                  {profile.name.trim() !== ''
                    ? profile.name
                    : prefs.mode === 'personal'
                      ? 'الدفتر الشخصي'
                      : 'الدفتر التجاري'}
                </strong>
                <span className="qy-more__book-meta">
                  {prefs.mode === 'personal' ? 'شخصي' : 'تجاري'} · {currencyFlag(activeCurrency)}{' '}
                  {fullCurrencyName(activeCurrency)}
                </span>
              </div>
            </div>

            <div className="qy-more__hero-switcher">
              <BookSwitcher />
            </div>
          </div>

          <div className="qy-more__health-grid">
            <button
              type="button"
              className="qy-more__health-cell"
              onClick={() => jumpToSection('security', 'settings-security-anchor')}
            >
              <span className="qy-more__health-label">
                {hasPin ? (
                  <ShieldCheck size={13} aria-hidden="true" />
                ) : (
                  <Lock size={13} aria-hidden="true" />
                )}
                <span>القفل</span>
              </span>
              <span className="qy-more__health-val">{hasPin ? 'مؤمّن' : 'بدون قفل'}</span>
            </button>

            <button
              type="button"
              className="qy-more__health-cell"
              onClick={() => navigate('/settings/backup')}
            >
              <span className="qy-more__health-label">
                <Database size={13} aria-hidden="true" />
                <span>النسخ</span>
              </span>
              <span className="qy-more__health-val">{backupLabel}</span>
            </button>

            <button
              type="button"
              className="qy-more__health-cell"
              onClick={() => jumpToSection('core', 'settings-reminder-anchor')}
            >
              <span className="qy-more__health-label">
                <Bell size={13} aria-hidden="true" />
                <span>التذكير</span>
              </span>
              <span className="qy-more__health-val">{reminderActive ? prefs.reminder.time : 'متوقف'}</span>
            </button>
          </div>
        </section>

        {/* 3. Quick Tools Row (3 real actions — zero duplication) */}
        <section className="qy-more__tools" aria-label="أدوات سريعة">
          <Link className="qy-more__tool-card" to="/settings/backup" data-testid="settings-to-backup">
            <span className="qy-more__tool-ico qy-more__tool-ico--purple" aria-hidden="true">
              <Database size={18} />
            </span>
            <span className="qy-more__tool-title">النسخ الاحتياطي</span>
            <span className="qy-more__tool-sub">حفظ واستعادة</span>
          </Link>

          <button type="button" className="qy-more__tool-card" onClick={() => setExportOpen(true)}>
            <span className="qy-more__tool-ico qy-more__tool-ico--ok" aria-hidden="true">
              <FileOutput size={18} />
            </span>
            <span className="qy-more__tool-title">مركز التقارير</span>
            <span className="qy-more__tool-sub">PDF و Excel</span>
          </button>

          <Link className="qy-more__tool-card" to="/help" data-testid="settings-to-help">
            <span className="qy-more__tool-ico qy-more__tool-ico--ok" aria-hidden="true">
              <HelpCircle size={18} />
            </span>
            <span className="qy-more__tool-title">مساعدة</span>
            <span className="qy-more__tool-sub">شرح طريقة الاستخدام</span>
          </Link>

          <Link className="qy-more__tool-card" to="/settings/audit" data-testid="settings-to-audit">
            <span className="qy-more__tool-ico qy-more__tool-ico--navy" aria-hidden="true">
              <History size={18} />
            </span>
            <span className="qy-more__tool-title">سجل التدقيق</span>
            <span className="qy-more__tool-sub">القيود والمحذوفات</span>
          </Link>
        </section>

        {/* 4. Category Tabs */}
        <div className="qy-more__tabs" role="tablist" aria-label="تصنيف الإعدادات">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              className="qy-more__tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* 5. Logically Grouped, Streamlined Settings Sections */}
        {showCore ? (
          <div className="qy-more__group">
            <h2 className="qy-more__group-title">الدفتر والتذكيرات</h2>
            <BusinessSection />
            <div id="settings-reminder-anchor">
              <ReminderSection />
            </div>
          </div>
        ) : null}

        {showFinance ? (
          <div className="qy-more__group">
            <h2 className="qy-more__group-title">الإعدادات المالية</h2>
            <CurrenciesSection />
            <RatesSection />
          </div>
        ) : null}

        {showSecurity ? (
          <div className="qy-more__group">
            <h2 className="qy-more__group-title">الأمان والإدخال الصوتي</h2>
            <div id="settings-security-anchor">
              <SecuritySection />
            </div>
            <VoiceSettingsSection />
          </div>
        ) : null}

        {/* 6. Quiet Minimal Footer */}
        <footer className="qy-more__footer">
          <p className="qy-more__footer-text">
            قيّد · الإصدار <span dir="ltr">{__APP_VERSION__}</span> · جميع بياناتك محفوظة محلياً على جهازك
          </p>
        </footer>

        <UnifiedExportSheet
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          initialKind="comprehensive"
          initialCurrency={activeCurrency}
        />
      </div>
    </LockGate>
  );
}
