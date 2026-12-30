/**
 * Unified Export Bottom Sheet ("تصدير التقارير وكشوفات الحساب").
 *
 * Self-contained and reusable from Dashboard, Cashbook, Budgets, Debts, and PartyView:
 *  - Reads directly from the single source of truth stores (Cashbook, Debts, Budgets, Settings/Branding).
 *  - Lets the user choose: Report Type, Currency (active currencies only + multi-currency split option),
 *    Period (Today / Week / Month / Custom), Format (PDF / Excel CSV), and Footer Toggles (Signature,
 *    Business-only Stamp, Verification QR).
 *  - Actions: "معاينة" (Live A4 Preview) | "حفظ في الجهاز" | "مشاركة واتساب".
 */

import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  MessageCircle,
  PieChart,
  Table2,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { todayIso } from '../../lib/dates';
import { whatsappLink } from '../../lib/share';
import { budgetAlertsStore } from '../../features/budgets/helpers';
import { budgetsStore } from '../../features/budgets/store';
import { downloadBlobWithReason, shareExportFile } from '../../features/cashbook/exportFiles';
import { saveNote } from '../../lib/download';
import { internalTransfersStore } from '../../features/cashbook/extras';
import { currencyExchangesStore } from '../../features/cashbook/exchange';
import { fullCurrencyName } from '../../features/cashbook/flags';
import { useCashbook } from '../../features/cashbook/useCashbook';
import { installmentsStore } from '../../features/debts/installments';
import { openDebts } from '../../features/debts/selectors';
import { allocationsStore, entriesStore, partiesStore } from '../../features/debts/store';
import { useStored } from '../../features/debts/useStored';
import { creditLimitsStore } from '../../features/debts/whatsapp';
import { activeDashboardCurrencies } from '../../features/home/dashboardHelpers';
import { brandingStore } from '../../features/settings/branding';
import { businessStore, prefsStore } from '../../features/settings/store';
import {
  buildClosureIntelligenceDocument,
  buildClosureIntelligenceWhatsappSummary,
  type ClosureCadence,
  type ClosureIntelligenceDocument,
} from './closureIntelligenceData';
import { generateClosureIntelligencePdf, generateDebtsIntelligencePdf } from './debtsClosurePdf';
import {
  buildDebtsIntelligenceDocument,
  buildDebtsIntelligenceWhatsappSummary,
  type DebtsComparisonPeriod,
  type DebtsIntelligenceDocument,
} from './debtsIntelligenceData';
import { ExecutivePreviewModal } from './ExecutivePreviewModal';
import { generateExecutiveReportPdf } from './executivePdf';
import {
  buildExecutiveReportDocument,
  buildExecutiveWhatsappSummary,
  type ExecutiveComparisonPeriod,
  type ExecutiveReportDocument,
  type ExecutiveScope,
} from './executiveReportData';
import { ClosureIntelligencePreviewModal, DebtsIntelligencePreviewModal } from './IntelligencePreviewModals';
import { ReportPreviewModal } from './ReportPreviewModal';
import { generateUnifiedCardPng } from './statementCardPng';
import { generateUnifiedReportPdf } from './unifiedPdf';
import {
  buildUnifiedCsvBlob,
  buildUnifiedReportDocument,
  buildUnifiedWhatsappSummary,
  resolveExportPeriod,
  type ExportFileFormat,
  type ExportPeriodPreset,
  type UnifiedReportDocument,
  type UnifiedReportKind,
} from './unifiedReportData';
import { buildUnifiedXlsxBlob } from './xlsxBuilder';
import './unifiedExport.css';

export interface UnifiedExportSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly initialKind?: UnifiedReportKind;
  readonly initialExecutiveScope?: ExecutiveScope;
  readonly initialCurrency?: string;
  readonly initialPartyId?: string;
  readonly initialClosingDateIso?: string;
}

export function UnifiedExportSheet({
  open,
  onClose,
  initialKind = 'comprehensive',
  initialExecutiveScope = 'general',
  initialCurrency = '',
  initialPartyId = '',
  initialClosingDateIso = '',
}: UnifiedExportSheetProps) {
  const today = todayIso();
  const prefs = useStored(prefsStore);
  const business = useStored(businessStore);
  const branding = useStored(brandingStore);
  const mode = prefs.mode;

  // Single Source of Truth stores
  const cashbook = useCashbook();
  const parties = useStored(partiesStore);
  const entries = useStored(entriesStore);
  const allocations = useStored(allocationsStore);
  const installments = useStored(installmentsStore);
  const creditLimits = useStored(creditLimitsStore);
  const budgets = useStored(budgetsStore);
  const transfers = useStored(internalTransfersStore);
  const exchanges = useStored(currencyExchangesStore);
  const alertPrefs = useStored(budgetAlertsStore);

  const fallbackCurrency = business.defaultCurrency !== '' ? business.defaultCurrency : 'YER';

  const activeCurrencies = useMemo(
    () =>
      activeDashboardCurrencies({
        cashItems: cashbook.items,
        ledgerEntries: entries,
        budgets,
        fallbackCurrency,
      }),
    [cashbook.items, entries, budgets, fallbackCurrency],
  );

  const openDebtsList = useMemo(() => openDebts(entries, allocations, today), [entries, allocations, today]);

  const defaultFooterFromBranding = [branding.paymentDetails ?? '', branding.defaultFooterNote ?? '']
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .join('\n');

  // Sheet form state
  const [kind, setKind] = useState<UnifiedReportKind>(initialKind);
  const [executiveScope, setExecutiveScope] = useState<ExecutiveScope>(initialExecutiveScope);
  const [comparisonPeriod, setComparisonPeriod] = useState<ExecutiveComparisonPeriod>('mom');
  const [debtsPeriod, setDebtsPeriod] = useState<DebtsComparisonPeriod>('last3');
  const [closureCadence, setClosureCadence] = useState<ClosureCadence>('daily');
  const [closureDateIso, setClosureDateIso] = useState<string>(initialClosingDateIso);
  const [currencyChoice, setCurrencyChoice] = useState<string>(initialCurrency || fallbackCurrency);
  const [partyId, setPartyId] = useState<string>(initialPartyId);
  const [periodPreset, setPeriodPreset] = useState<ExportPeriodPreset>('month');
  const [customStart, setCustomStart] = useState<string>(today.slice(0, 8) + '01');
  const [customEnd, setCustomEnd] = useState<string>(today);
  const [format, setFormat] = useState<ExportFileFormat>('pdf');

  // The preview's save button must name the file it will write. Choosing Excel and getting a PDF is the screen telling
  // the merchant something untrue about what is in his hand.
  const formatSaveLabel = (choice: ExportFileFormat): string => {
    if (choice === 'xlsx') return 'حفظ Excel';
    if (choice === 'csv') return 'حفظ CSV';
    if (choice === 'png') return 'حفظ صورة';
    return 'حفظ PDF';
  };

  // Optional visual & accounting elements
  const [showSignature, setShowSignature] = useState<boolean>(true);
  const [showStamp, setShowStamp] = useState<boolean>(mode === 'business');
  const [showQr, setShowQr] = useState<boolean>(true);
  const [printFriendly, setPrintFriendly] = useState<boolean>(false);
  const [showWatermark, setShowWatermark] = useState<boolean>(false);
  const [showTafqeet, setShowTafqeet] = useState<boolean>(true);
  const [includeCancelled, setIncludeCancelled] = useState<boolean>(true);
  const [showBalanceConfirmation, setShowBalanceConfirmation] = useState<boolean>(false);
  const [hidePartyNames, setHidePartyNames] = useState<boolean>(false);

  // Collapsed kind switcher (only expanded if user taps «تغيير»)
  const [showKindPicker, setShowKindPicker] = useState<boolean>(false);
  // Collapsed advanced options (print elements + beneficiary info + footer notes)
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [ownerDraft, setOwnerDraft] = useState<string>(branding.ownerName ?? '');
  const [activityDraft, setActivityDraft] = useState<string>(branding.activity ?? '');
  const [phoneDraft, setPhoneDraft] = useState<string>(branding.phone);
  const [footerNoteDraft, setFooterNoteDraft] = useState<string>(defaultFooterFromBranding);

  // Preview & execution state
  const [previewDoc, setPreviewDoc] = useState<UnifiedReportDocument | null>(null);
  const [executivePreviewDoc, setExecutivePreviewDoc] = useState<ExecutiveReportDocument | null>(null);
  const [debtsPreviewDoc, setDebtsPreviewDoc] = useState<DebtsIntelligenceDocument | null>(null);
  const [closurePreviewDoc, setClosurePreviewDoc] = useState<ClosureIntelligenceDocument | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  // What the phone is doing right now. He asked to see the download happen: a state that says it is working, then the
  // finished state with the real name and folder. A spinner with no words is not that.
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [note, setNote] = useState<{
    readonly text: string;
    readonly tone: 'ok' | 'info' | 'error';
    readonly whatsappUrl?: string;
  } | null>(null);

  const isAnalyticalKind =
    kind === 'executive' || kind === 'debts_intelligence' || kind === 'closure_intelligence';
  const activeTab: 'analytical' | 'standard' = isAnalyticalKind ? 'analytical' : 'standard';

  // Lock background page scroll while sheet is open so no double scrollbar appears
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Sync defaults whenever the sheet opens
  useEffect(() => {
    if (!open) return;
    const sanitizedKind =
      (initialKind === 'closing' || initialKind === 'closure_intelligence') && mode !== 'business'
        ? 'comprehensive'
        : initialKind;
    setKind(sanitizedKind);
    setExecutiveScope(initialExecutiveScope);
    setComparisonPeriod('mom');
    setDebtsPeriod('last3');
    setClosureCadence('daily');
    setClosureDateIso(initialClosingDateIso);
    const chosenCur =
      initialCurrency !== '' && activeCurrencies.includes(initialCurrency)
        ? initialCurrency
        : (activeCurrencies[0] ?? fallbackCurrency);
    setCurrencyChoice(chosenCur);
    setPartyId(initialPartyId);
    setPeriodPreset('month');
    setCustomStart(today.slice(0, 8) + '01');
    setCustomEnd(today);
    setFormat('pdf');
    setShowStamp(mode === 'business');
    setPrintFriendly(false);
    setShowWatermark(false);
    setShowTafqeet(true);
    setIncludeCancelled(true);
    setShowBalanceConfirmation(false);
    setHidePartyNames(false);
    setShowKindPicker(false);
    setShowAdvanced(false);
    setOwnerDraft(branding.ownerName ?? '');
    setActivityDraft(branding.activity ?? '');
    setPhoneDraft(branding.phone);
    setFooterNoteDraft(defaultFooterFromBranding);
    setPreviewDoc(null);
    setExecutivePreviewDoc(null);
    setDebtsPreviewDoc(null);
    setClosurePreviewDoc(null);
    setNote(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialKind, initialExecutiveScope, initialCurrency, initialPartyId, initialClosingDateIso]);

  const analyticalOptions = useMemo(() => {
    const list: {
      readonly id: UnifiedReportKind;
      readonly label: string;
      readonly subtitle: string;
      readonly wide?: boolean;
    }[] = [
      { id: 'executive', label: 'تحليلي ذكي', subtitle: 'الدخل والمصروف والاتجاه' },
      { id: 'debts_intelligence', label: 'تحليل الديون', subtitle: 'التحصيل وأعمار الذمم' },
    ];
    if (mode === 'business') {
      list.push({
        id: 'closure_intelligence',
        label: 'تحليل الجرد والإغلاق',
        subtitle: 'مطابقة الدرج والسيولة والفروقات',
        wide: true,
      });
    }
    return list;
  }, [mode]);

  const standardOptions = useMemo(() => {
    const list: {
      readonly id: UnifiedReportKind;
      readonly label: string;
      readonly wide?: boolean;
    }[] = [
      { id: 'comprehensive', label: 'تقرير شامل', wide: mode !== 'business' },
      { id: 'statement', label: 'كشف حساب' },
      { id: 'cashbook', label: 'الصندوق' },
      { id: 'budget', label: 'الميزانية' },
      { id: 'aging', label: 'أعمار الديون' },
    ];
    if (mode === 'business') {
      list.push({ id: 'closing', label: 'الجرد والإغلاق' });
    }
    return list;
  }, [mode]);

  const selectedReportLabel = useMemo(() => {
    const all = [
      ...analyticalOptions.map((o) => ({ id: o.id, label: o.label })),
      ...standardOptions.map((o) => ({ id: o.id, label: o.label })),
    ];
    return all.find((item) => item.id === kind)?.label ?? 'تقرير شامل';
  }, [analyticalOptions, standardOptions, kind]);

  const renderReportIcon = (id: UnifiedReportKind, size = 16) => {
    switch (id) {
      case 'executive':
        return <TrendingUp size={size} aria-hidden="true" />;
      case 'debts_intelligence':
        return <Users size={size} aria-hidden="true" />;
      case 'closure_intelligence':
        return <ClipboardCheck size={size} aria-hidden="true" />;
      case 'comprehensive':
        return <Layers size={size} aria-hidden="true" />;
      case 'statement':
        return <UserCheck size={size} aria-hidden="true" />;
      case 'cashbook':
        return <Wallet size={size} aria-hidden="true" />;
      case 'budget':
        return <PieChart size={size} aria-hidden="true" />;
      case 'aging':
        return <Clock size={size} aria-hidden="true" />;
      case 'closing':
        return <ClipboardCheck size={size} aria-hidden="true" />;
    }
  };

  const availableClosingsForCurrency = useMemo(() => {
    const targetCur = currencyChoice === 'ALL' ? '' : currencyChoice;
    return cashbook.closings
      .filter((c) => targetCur === '' || c.currency === targetCur)
      .slice()
      .sort((a, b) => (a.dateIso < b.dateIso ? 1 : a.dateIso > b.dateIso ? -1 : 0));
  }, [cashbook.closings, currencyChoice]);

  const persistBrandingDrafts = (): void => {
    if (!brandingStore.isWritable()) return;
    if (
      ownerDraft.trim() !== (branding.ownerName ?? '').trim() ||
      activityDraft.trim() !== (branding.activity ?? '').trim() ||
      phoneDraft.trim() !== branding.phone.trim()
    ) {
      brandingStore.set({
        ...branding,
        ownerName: ownerDraft.trim().slice(0, 80),
        activity: activityDraft.trim().slice(0, 80),
        phone: phoneDraft.trim().slice(0, 32),
      });
    }
  };

  const buildCurrentDoc = (): UnifiedReportDocument => {
    persistBrandingDrafts();

    const currencies =
      currencyChoice === 'ALL'
        ? activeCurrencies
        : [
            activeCurrencies.includes(currencyChoice)
              ? currencyChoice
              : (activeCurrencies[0] ?? fallbackCurrency),
          ];

    const period = resolveExportPeriod(periodPreset, today, customStart, customEnd);
    return buildUnifiedReportDocument({
      kind,
      currencies,
      period,
      today,
      mode,
      shopName: business.name,
      ownerName: ownerDraft.trim(),
      activity: activityDraft.trim(),
      phone: phoneDraft.trim(),
      registry: business.registry ?? '',
      partyId: kind === 'statement' ? partyId : '',
      nearPercent: alertPrefs.nearPercent,
      options: {
        showSignature,
        showStamp: mode === 'business' && showStamp,
        showQr,
        printFriendly,
        showWatermark,
        showTafqeet,
        includeCancelled,
        showBalanceConfirmation: kind === 'statement' && showBalanceConfirmation,
        hidePartyNames: kind === 'aging' && hidePartyNames,
        footerNote: footerNoteDraft.trim(),
        customLogoDataUrl: mode === 'business' ? branding.logoDataUrl : null,
        stampDataUrl: mode === 'business' ? (branding.stampDataUrl ?? null) : null,
        signatureDataUrl: branding.signatureDataUrl ?? null,
      },
      parties,
      entries,
      openDebts: openDebtsList,
      installments,
      cashItems: cashbook.items,
      transfers,
      exchanges,
      budgets,
      closings: cashbook.closings,
    });
  };

  const selectedCurrencies = (): readonly string[] =>
    currencyChoice === 'ALL'
      ? activeCurrencies
      : [
          activeCurrencies.includes(currencyChoice)
            ? currencyChoice
            : (activeCurrencies[0] ?? fallbackCurrency),
        ];

  const buildCurrentExecutiveDoc = (): ExecutiveReportDocument => {
    persistBrandingDrafts();
    return buildExecutiveReportDocument({
      currencies: selectedCurrencies(),
      comparisonPeriod,
      scope: executiveScope,
      today,
      mode,
      shopName: business.name,
      ownerName: ownerDraft.trim(),
      phone: phoneDraft.trim(),
      activity: mode === 'business' ? activityDraft.trim() : '',
      nearPercent: alertPrefs.nearPercent,
      showQr,
      cashItems: cashbook.items,
      budgets,
    });
  };

  const buildCurrentDebtsIntelDoc = (): DebtsIntelligenceDocument => {
    persistBrandingDrafts();
    return buildDebtsIntelligenceDocument({
      currencies: selectedCurrencies(),
      comparisonPeriod: debtsPeriod,
      today,
      mode,
      shopName: business.name,
      ownerName: ownerDraft.trim(),
      phone: phoneDraft.trim(),
      activity: mode === 'business' ? activityDraft.trim() : '',
      showQr,
      parties,
      entries,
      openDebts: openDebtsList,
      creditLimits,
    });
  };

  const buildCurrentClosureIntelDoc = (): ClosureIntelligenceDocument => {
    persistBrandingDrafts();
    return buildClosureIntelligenceDocument({
      currencies: selectedCurrencies(),
      cadence: closureCadence,
      targetClosingDateIso: closureDateIso !== '' ? closureDateIso : undefined,
      today,
      shopName: business.name,
      ownerName: ownerDraft.trim(),
      phone: phoneDraft.trim(),
      activity: activityDraft.trim(),
      showSignature,
      showStamp: mode === 'business' && showStamp,
      showQr,
      cashItems: cashbook.items,
      transfers,
      exchanges,
      closings: cashbook.closings,
    });
  };

  const deliverPdfBlob = async (
    delivery: 'download' | 'whatsapp',
    blob: Blob,
    fileName: string,
    title: string,
    summaryText: string,
  ): Promise<void> => {
    if (delivery === 'download') {
      setBusyLabel('جارٍ حفظ «' + fileName + '» في مجلد Download/qayyed…');
      const saved = await downloadBlobWithReason(blob, fileName);
      setBusyLabel(null);
      setNote(saveNote(saved, 'التقرير التحليلي PDF'));
      return;
    }

    const outcome = await shareExportFile({
      blob,
      fileName,
      title,
      text: summaryText,
    });
    if (outcome === 'shared') {
      setNote({ text: 'تمت مشاركة التقرير التحليلي PDF بنجاح.', tone: 'ok' });
    } else if (outcome === 'cancelled') {
      setNote(null);
    } else {
      const kept = await downloadBlobWithReason(blob, fileName);
      setNote(
        kept.ok
          ? {
              text:
                saveNote(kept, 'التقرير التحليلي PDF').text +
                ' اضغط «فتح واتساب» لإرسال الملخص وإرفاق الملف.',
              tone: 'info',
              whatsappUrl: whatsappLink(summaryText),
            }
          : { text: `تعذّر حفظ الملف: ${kept.reason ?? 'ما في ملف جاهز للإرفاق'}.`, tone: 'error' },
      );
    }
  };

  const executeExecutiveExport = async (
    delivery: 'download' | 'whatsapp',
    existingDoc?: ExecutiveReportDocument,
  ): Promise<void> => {
    setBusy(true);
    setNote(null);
    try {
      const execDoc = existingDoc ?? buildCurrentExecutiveDoc();
      const blob = await generateExecutiveReportPdf(execDoc);
      await deliverPdfBlob(
        delivery,
        blob,
        `${execDoc.fileStem}.pdf`,
        execDoc.title,
        buildExecutiveWhatsappSummary(execDoc),
      );
    } catch {
      setNote({ text: 'تعذّر تجهيز التقرير التحليلي، حاول مرة أخرى.', tone: 'error' });
    } finally {
      setBusy(false);
      setBusyLabel(null);
    }
  };

  const executeDebtsIntelExport = async (
    delivery: 'download' | 'whatsapp',
    existingDoc?: DebtsIntelligenceDocument,
  ): Promise<void> => {
    setBusy(true);
    setNote(null);
    try {
      const dDoc = existingDoc ?? buildCurrentDebtsIntelDoc();
      const blob = await generateDebtsIntelligencePdf(dDoc);
      await deliverPdfBlob(
        delivery,
        blob,
        `${dDoc.fileStem}.pdf`,
        dDoc.title,
        buildDebtsIntelligenceWhatsappSummary(dDoc),
      );
    } catch {
      setNote({ text: 'تعذّر تجهيز تقرير تحليل الديون، حاول مرة أخرى.', tone: 'error' });
    } finally {
      setBusy(false);
      setBusyLabel(null);
    }
  };

  const executeClosureIntelExport = async (
    delivery: 'download' | 'whatsapp',
    existingDoc?: ClosureIntelligenceDocument,
  ): Promise<void> => {
    setBusy(true);
    setNote(null);
    try {
      const cDoc = existingDoc ?? buildCurrentClosureIntelDoc();
      const blob = await generateClosureIntelligencePdf(cDoc);
      await deliverPdfBlob(
        delivery,
        blob,
        `${cDoc.fileStem}.pdf`,
        cDoc.title,
        buildClosureIntelligenceWhatsappSummary(cDoc),
      );
    } catch {
      setNote({ text: 'تعذّر تجهيز تقرير الجرد والإغلاق، حاول مرة أخرى.', tone: 'error' });
    } finally {
      setBusy(false);
      setBusyLabel(null);
    }
  };

  const executeExport = async (
    delivery: 'download' | 'whatsapp',
    overrideFormat?: ExportFileFormat,
    existingDoc?: UnifiedReportDocument,
  ): Promise<void> => {
    if (existingDoc === undefined) {
      if (kind === 'executive') {
        await executeExecutiveExport(delivery);
        return;
      }
      if (kind === 'debts_intelligence') {
        await executeDebtsIntelExport(delivery);
        return;
      }
      if (kind === 'closure_intelligence') {
        await executeClosureIntelExport(delivery);
        return;
      }
    }
    setBusy(true);
    setNote(null);
    try {
      const doc = existingDoc ?? buildCurrentDoc();
      const targetFormat = overrideFormat ?? format;
      const summaryText = buildUnifiedWhatsappSummary(doc);
      let blob: Blob;
      let ext: string;
      let label: string;
      if (targetFormat === 'pdf') {
        blob = await generateUnifiedReportPdf(doc);
        ext = 'pdf';
        label = 'PDF';
      } else if (targetFormat === 'xlsx') {
        blob = buildUnifiedXlsxBlob(doc);
        ext = 'xlsx';
        label = 'Excel (.xlsx)';
      } else if (targetFormat === 'png') {
        blob = await generateUnifiedCardPng(doc);
        ext = 'png';
        label = 'صورة واتساب (PNG)';
      } else {
        blob = buildUnifiedCsvBlob(doc);
        ext = 'csv';
        label = 'CSV';
      }
      const fileName = `${doc.fileStem}.${ext}`;

      if (delivery === 'download') {
        setBusyLabel('جارٍ حفظ «' + fileName + '» في مجلد Download/qayyed…');
        const saved = await downloadBlobWithReason(blob, fileName);
        setBusyLabel(null);
        setNote(saveNote(saved, `ملف ${label}`));
        return;
      }

      const outcome = await shareExportFile({
        blob,
        fileName,
        title: doc.title,
        text: summaryText,
      });
      if (outcome === 'shared') {
        setNote({ text: `تمت مشاركة ملف ${label} بنجاح.`, tone: 'ok' });
      } else if (outcome === 'cancelled') {
        setNote(null);
      } else {
        const kept = await downloadBlobWithReason(blob, fileName);
        setNote(
          kept.ok
            ? {
                text: saveNote(kept, `ملف ${label}`).text + ' اضغط «فتح واتساب» لإرسال الملخص وإرفاق الملف.',
                tone: 'info',
                whatsappUrl: whatsappLink(summaryText),
              }
            : { text: `تعذّر حفظ الملف: ${kept.reason ?? 'ما في ملف جاهز للإرفاق'}.`, tone: 'error' },
        );
      }
    } catch {
      setNote({ text: 'تعذّر تجهيز التقرير، حاول مرة أخرى.', tone: 'error' });
    } finally {
      setBusy(false);
      setBusyLabel(null);
    }
  };

  if (!open) return null;

  return (
    <>
      <div
        className="qy-uexp qy-uexp__backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="تصدير التقارير وكشوفات الحساب"
        data-testid="unified-export-sheet"
        onClick={onClose}
      >
        <div className="qy-uexp__panel" onClick={(e) => e.stopPropagation()}>
          <div className="qy-uexp__top">
            <div className="qy-uexp__handle" aria-hidden="true" />
            <div className="qy-uexp__head">
              <div className="qy-uexp__title-wrap">
                <h2 className="qy-uexp__title">تصدير التقرير</h2>
              </div>
              <button
                type="button"
                className="qy-uexp__close"
                aria-label="إغلاق"
                data-testid="unified-export-close"
                onClick={onClose}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="qy-uexp__body">
            {/* Selected Report Summary Bar — avoids repeating all report options when one is already chosen */}
            <div className="qy-uexp__selected-wrap">
              <div className="qy-uexp__selected-bar">
                <span className="qy-uexp__selected-ico">{renderReportIcon(kind, 17)}</span>
                <span className="qy-uexp__selected-text">
                  <strong>{selectedReportLabel}</strong>
                  <span data-testid={isAnalyticalKind ? 'executive-pdf-note' : undefined}>
                    {isAnalyticalKind ? 'تقرير تحليلي · A4 بدون إنترنت' : 'تصدير كشف أو تقرير'}
                  </span>
                </span>
                <button
                  type="button"
                  className="qy-uexp__change-btn"
                  aria-expanded={showKindPicker}
                  data-testid="export-change-kind"
                  onClick={() => setShowKindPicker((v) => !v)}
                >
                  <span>{showKindPicker ? 'إخفاء' : 'تغيير'}</span>
                  {showKindPicker ? (
                    <ChevronUp size={15} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={15} aria-hidden="true" />
                  )}
                </button>
              </div>

              {showKindPicker ? (
                <div className="qy-uexp__picker-drawer">
                  <div className="qy-uexp__seg" role="tablist" aria-label="فئة التقرير">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'analytical'}
                      className="qy-uexp__seg-btn"
                      data-testid="export-tab-analytical"
                      onClick={() => {
                        if (!isAnalyticalKind) {
                          setKind('executive');
                          setNote(null);
                        }
                      }}
                    >
                      <BarChart3 size={15} aria-hidden="true" />
                      <span>تقارير تحليلية (PDF)</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'standard'}
                      className="qy-uexp__seg-btn"
                      data-testid="export-tab-standard"
                      onClick={() => {
                        if (isAnalyticalKind) {
                          setKind('comprehensive');
                          setNote(null);
                        }
                      }}
                    >
                      <FileText size={15} aria-hidden="true" />
                      <span>كشوفات وتقارير</span>
                    </button>
                  </div>

                  {activeTab === 'analytical' ? (
                    <div className="qy-uexp__cards">
                      {analyticalOptions.map((opt) => {
                        const selected = kind === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`qy-uexp__card${opt.wide ? ' qy-uexp__card--wide' : ''}`}
                            aria-pressed={selected}
                            data-testid={`export-kind-${opt.id}`}
                            onClick={() => {
                              setKind(opt.id);
                              setNote(null);
                              setShowKindPicker(false);
                            }}
                          >
                            <span className="qy-uexp__card-ico">{renderReportIcon(opt.id, 17)}</span>
                            <span className="qy-uexp__card-text">
                              <strong>{opt.label}</strong>
                              <span>{opt.subtitle}</span>
                            </span>
                            {selected ? (
                              <span className="qy-uexp__card-check" aria-hidden="true">
                                <Check size={12} strokeWidth={3} />
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="qy-uexp__tiles">
                      {standardOptions.map((opt) => {
                        const selected = kind === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`qy-uexp__tile${opt.wide ? ' qy-uexp__tile--wide' : ''}`}
                            aria-pressed={selected}
                            data-testid={`export-kind-${opt.id}`}
                            onClick={() => {
                              setKind(opt.id);
                              setNote(null);
                              setShowKindPicker(false);
                            }}
                          >
                            <span className="qy-uexp__tile-ico">{renderReportIcon(opt.id, 15)}</span>
                            <span className="qy-uexp__tile-label">{opt.label}</span>
                            {selected ? (
                              <span className="qy-uexp__card-check" aria-hidden="true">
                                <Check size={11} strokeWidth={3} />
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            {/* Grouped Settings Box: Currency, Period, Party / Target Closing / Format */}
            <div className="qy-uexp__settings-box">
              {kind === 'statement' && parties.length > 0 ? (
                <label className="qy-uexp__field">
                  <span>{mode === 'business' ? 'العميل / المورد' : 'الشخص'}</span>
                  <select
                    value={partyId}
                    data-testid="unified-export-party"
                    onChange={(e) => {
                      setPartyId(e.target.value);
                      setNote(null);
                    }}
                  >
                    <option value="">كل الديون</option>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <div className="qy-uexp__grid-2">
                <label className="qy-uexp__field">
                  <span>العملة</span>
                  <select
                    value={currencyChoice}
                    data-testid="unified-export-currency"
                    onChange={(e) => {
                      setCurrencyChoice(e.target.value);
                      setNote(null);
                    }}
                  >
                    {activeCurrencies.map((code) => (
                      <option key={code} value={code}>
                        {fullCurrencyName(code)} ({code})
                      </option>
                    ))}
                    {activeCurrencies.length > 1 ? (
                      <option value="ALL">كل العملات (صفحة لكل عملة)</option>
                    ) : null}
                  </select>
                </label>

                {kind === 'executive' ? (
                  <label className="qy-uexp__field">
                    <span>فترة المقارنة</span>
                    <select
                      value={comparisonPeriod}
                      data-testid="executive-comparison-period"
                      onChange={(e) => {
                        setComparisonPeriod(e.target.value as ExecutiveComparisonPeriod);
                        setNote(null);
                      }}
                    >
                      <option value="mom">الشهر الحالي مقابل الماضي</option>
                      <option value="last3">آخر 3 أشهر</option>
                      <option value="last6">آخر 6 أشهر</option>
                    </select>
                  </label>
                ) : kind === 'debts_intelligence' ? (
                  <label className="qy-uexp__field">
                    <span>فترة المقارنة</span>
                    <select
                      value={debtsPeriod}
                      data-testid="debts-intelligence-period"
                      onChange={(e) => {
                        setDebtsPeriod(e.target.value as DebtsComparisonPeriod);
                        setNote(null);
                      }}
                    >
                      <option value="last3">آخر 3 أشهر</option>
                      <option value="last6">آخر 6 أشهر</option>
                    </select>
                  </label>
                ) : kind === 'closure_intelligence' ? (
                  <label className="qy-uexp__field">
                    <span>نوع الإغلاق</span>
                    <select
                      value={closureCadence}
                      data-testid="closure-intelligence-cadence"
                      onChange={(e) => {
                        setClosureCadence(e.target.value as ClosureCadence);
                        setNote(null);
                      }}
                    >
                      <option value="daily">إغلاق يومي</option>
                      <option value="weekly">إغلاق أسبوعي</option>
                    </select>
                  </label>
                ) : (
                  <label className="qy-uexp__field">
                    <span>الفترة الزمنية</span>
                    <select
                      value={periodPreset}
                      data-testid="unified-export-period"
                      onChange={(e) => {
                        setPeriodPreset(e.target.value as ExportPeriodPreset);
                        setNote(null);
                      }}
                    >
                      <option value="today">اليوم</option>
                      <option value="week">هذا الأسبوع</option>
                      <option value="month">هذا الشهر</option>
                      <option value="custom">تخصيص من–إلى</option>
                    </select>
                  </label>
                )}
              </div>

              {kind === 'closure_intelligence' && availableClosingsForCurrency.length > 0 ? (
                <label className="qy-uexp__field">
                  <span>الإغلاق المستهدف</span>
                  <select
                    value={closureDateIso}
                    data-testid="closure-intelligence-target"
                    onChange={(e) => {
                      setClosureDateIso(e.target.value);
                      setNote(null);
                    }}
                  >
                    <option value="">أحدث إغلاق معتمد</option>
                    {availableClosingsForCurrency.slice(0, 15).map((cl) => (
                      <option key={`${cl.dateIso}-${cl.currency}`} value={cl.dateIso}>
                        {cl.dateIso} ({cl.currency}) — مراجعة {String(cl.revisions.length)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {!isAnalyticalKind && periodPreset === 'custom' ? (
                <div className="qy-uexp__grid-2">
                  <label className="qy-uexp__field">
                    <span>من تاريخ</span>
                    <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
                  </label>
                  <label className="qy-uexp__field">
                    <span>إلى تاريخ</span>
                    <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
                  </label>
                </div>
              ) : null}

              {!isAnalyticalKind ? (
                <div className="qy-uexp__field">
                  <span>الصيغة</span>
                  <div className="qy-uexp__formats" role="radiogroup" aria-label="صيغة التصدير">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={format === 'pdf'}
                      className="qy-uexp__format-btn"
                      data-testid="unified-format-pdf"
                      onClick={() => {
                        setFormat('pdf');
                        setNote(null);
                      }}
                    >
                      <FileText size={15} aria-hidden="true" />
                      <span>PDF</span>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={format === 'xlsx'}
                      className="qy-uexp__format-btn"
                      data-testid="unified-format-xlsx"
                      onClick={() => {
                        setFormat('xlsx');
                        setNote(null);
                      }}
                    >
                      <FileSpreadsheet size={15} aria-hidden="true" />
                      <span>Excel</span>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={format === 'png'}
                      className="qy-uexp__format-btn"
                      data-testid="unified-format-png"
                      onClick={() => {
                        setFormat('png');
                        setNote(null);
                      }}
                    >
                      <ImageIcon size={15} aria-hidden="true" />
                      <span>صورة</span>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={format === 'csv'}
                      className="qy-uexp__format-btn"
                      data-testid="unified-format-csv"
                      onClick={() => {
                        setFormat('csv');
                        setNote(null);
                      }}
                    >
                      <Table2 size={15} aria-hidden="true" />
                      <span>CSV</span>
                    </button>
                  </div>
                </div>
              ) : null}

              {kind === 'aging' ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={hidePartyNames}
                  aria-label="ملخص بالأرقام فقط وإخفاء أسماء العملاء"
                  className="qy-uexp__toggle-chip qy-uexp__privacy-row"
                  data-testid="toggle-export-hide-names"
                  onClick={() => setHidePartyNames((v) => !v)}
                >
                  <span>إخفاء أسماء العملاء (ملخص بالأرقام فقط)</span>
                  <span className="qy-uexp__switch-track" aria-hidden="true">
                    <span className="qy-uexp__switch-thumb" />
                  </span>
                </button>
              ) : null}
            </div>

            {/* Single Collapsed Advanced Disclosure */}
            <div className="qy-uexp__advanced">
              <button
                type="button"
                className="qy-uexp__adv-trigger"
                aria-expanded={showAdvanced}
                data-testid="export-advanced-toggle"
                onClick={(e) => {
                  const next = !showAdvanced;
                  const container = e.currentTarget.parentElement;
                  setShowAdvanced(next);
                  if (next && container !== null) {
                    requestAnimationFrame(() => {
                      container.scrollIntoView({ block: 'start', behavior: 'smooth' });
                    });
                  }
                }}
              >
                <span className="qy-uexp__adv-title">
                  <strong>تخصيص متقدم</strong>
                  <span className="qy-uexp__adv-sub">
                    {mode === 'business'
                      ? 'الختم · التوقيع · QR · بيانات المنشأة'
                      : 'التوقيع · QR · الهاتف والملاحظات'}
                  </span>
                </span>
                {showAdvanced ? (
                  <ChevronUp size={18} aria-hidden="true" />
                ) : (
                  <ChevronDown size={18} aria-hidden="true" />
                )}
              </button>

              {showAdvanced ? (
                <div className="qy-uexp__adv-body">
                  <div className="qy-uexp__toggles-grid">
                    {kind !== 'executive' && kind !== 'debts_intelligence' ? (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={showSignature}
                        aria-label="توقيع المالك / المسؤول"
                        className="qy-uexp__toggle-chip"
                        data-testid="toggle-export-signature"
                        onClick={() => setShowSignature((v) => !v)}
                      >
                        <span>التوقيع</span>
                        <span className="qy-uexp__switch-track" aria-hidden="true">
                          <span className="qy-uexp__switch-thumb" />
                        </span>
                      </button>
                    ) : null}

                    {kind !== 'executive' && kind !== 'debts_intelligence' && mode === 'business' ? (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={showStamp}
                        aria-label="ختم المنشأة"
                        className="qy-uexp__toggle-chip"
                        data-testid="toggle-export-stamp"
                        onClick={() => setShowStamp((v) => !v)}
                      >
                        <span>ختم المنشأة</span>
                        <span className="qy-uexp__switch-track" aria-hidden="true">
                          <span className="qy-uexp__switch-thumb" />
                        </span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      role="switch"
                      aria-checked={showQr}
                      aria-label="رمز التحقق QR"
                      className="qy-uexp__toggle-chip"
                      data-testid="toggle-export-qr"
                      onClick={() => setShowQr((v) => !v)}
                    >
                      <span>رمز QR</span>
                      <span className="qy-uexp__switch-track" aria-hidden="true">
                        <span className="qy-uexp__switch-thumb" />
                      </span>
                    </button>

                    {!isAnalyticalKind ? (
                      <>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={showTafqeet}
                          aria-label="كتابة الرصيد بالحروف (التفقيط)"
                          className="qy-uexp__toggle-chip"
                          data-testid="toggle-export-tafqeet"
                          onClick={() => setShowTafqeet((v) => !v)}
                        >
                          <span>التفقيط</span>
                          <span className="qy-uexp__switch-track" aria-hidden="true">
                            <span className="qy-uexp__switch-thumb" />
                          </span>
                        </button>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={printFriendly}
                          aria-label="وضع الطباعة الموفّر للحبر"
                          className="qy-uexp__toggle-chip"
                          data-testid="toggle-export-print-friendly"
                          onClick={() => setPrintFriendly((v) => !v)}
                        >
                          <span>توفير الحبر</span>
                          <span className="qy-uexp__switch-track" aria-hidden="true">
                            <span className="qy-uexp__switch-thumb" />
                          </span>
                        </button>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={showWatermark}
                          aria-label="علامة مائية في الخلفية"
                          className="qy-uexp__toggle-chip"
                          data-testid="toggle-export-watermark"
                          onClick={() => setShowWatermark((v) => !v)}
                        >
                          <span>علامة مائية</span>
                          <span className="qy-uexp__switch-track" aria-hidden="true">
                            <span className="qy-uexp__switch-thumb" />
                          </span>
                        </button>

                        {kind === 'statement' ? (
                          <>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={!includeCancelled}
                              aria-label="إخفاء القيود الملغاة"
                              className="qy-uexp__toggle-chip"
                              data-testid="toggle-export-hide-cancelled"
                              onClick={() => setIncludeCancelled((v) => !v)}
                            >
                              <span>إخفاء الملغاة</span>
                              <span className="qy-uexp__switch-track" aria-hidden="true">
                                <span className="qy-uexp__switch-thumb" />
                              </span>
                            </button>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={showBalanceConfirmation}
                              aria-label="إقرار مطابقة الرصيد وتوقيع العميل"
                              className="qy-uexp__toggle-chip"
                              data-testid="toggle-export-confirm-box"
                              onClick={() => setShowBalanceConfirmation((v) => !v)}
                            >
                              <span>إقرار الرصيد</span>
                              <span className="qy-uexp__switch-track" aria-hidden="true">
                                <span className="qy-uexp__switch-thumb" />
                              </span>
                            </button>
                          </>
                        ) : null}
                      </>
                    ) : null}
                  </div>

                  <div className="qy-uexp__adv-divider" />

                  <div className="qy-uexp__grid-2">
                    {mode === 'business' ? (
                      <>
                        <label className="qy-uexp__field">
                          <span>المالك / المسؤول</span>
                          <input
                            type="text"
                            placeholder="مثال: أ. أحمد المطري"
                            value={ownerDraft}
                            onChange={(e) => setOwnerDraft(e.target.value)}
                          />
                        </label>
                        <label className="qy-uexp__field">
                          <span>نوع النشاط</span>
                          <input
                            type="text"
                            placeholder="مثال: تجارة عامة وتجزئة"
                            value={activityDraft}
                            onChange={(e) => setActivityDraft(e.target.value)}
                          />
                        </label>
                      </>
                    ) : null}
                    <label className="qy-uexp__field">
                      <span>رقم الهاتف (اختياري)</span>
                      <input
                        type="tel"
                        dir="ltr"
                        placeholder="+967 77X XXX XXX"
                        value={phoneDraft}
                        onChange={(e) => setPhoneDraft(e.target.value)}
                      />
                    </label>
                  </div>
                  {!isAnalyticalKind ? (
                    <label className="qy-uexp__field">
                      <span>ملاحظة ختامية / بيانات السداد (اختياري)</span>
                      <textarea
                        placeholder="مثال: التحويل عبر محفظة جوالي / الكريمي حساب رقم..."
                        value={footerNoteDraft}
                        onChange={(e) => setFooterNoteDraft(e.target.value)}
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* Slim Single-Row Sticky Footer */}
          <div className="qy-uexp__footer">
            <div className="qy-uexp__actions">
              <button
                type="button"
                className="qy-uexp__btn qy-uexp__btn--preview"
                disabled={busy}
                aria-label="معاينة التقرير"
                data-testid="unified-export-preview"
                onClick={() => {
                  setNote(null);
                  if (kind === 'executive') {
                    setExecutivePreviewDoc(buildCurrentExecutiveDoc());
                  } else if (kind === 'debts_intelligence') {
                    setDebtsPreviewDoc(buildCurrentDebtsIntelDoc());
                  } else if (kind === 'closure_intelligence') {
                    setClosurePreviewDoc(buildCurrentClosureIntelDoc());
                  } else {
                    setPreviewDoc(buildCurrentDoc());
                  }
                }}
              >
                <Eye size={16} aria-hidden="true" />
                <span>معاينة</span>
              </button>

              <button
                type="button"
                className="qy-uexp__btn qy-uexp__btn--save"
                disabled={busy}
                aria-label="حفظ في الجهاز"
                data-testid="unified-export-download"
                onClick={() => void executeExport('download')}
              >
                <Download size={16} aria-hidden="true" />
                <span>حفظ</span>
              </button>

              <button
                type="button"
                className="qy-uexp__btn qy-uexp__btn--wa"
                disabled={busy}
                aria-label="مشاركة واتساب"
                data-testid="unified-export-whatsapp"
                onClick={() => void executeExport('whatsapp')}
              >
                <MessageCircle size={16} aria-hidden="true" />
                <span>{busy ? 'جارٍ...' : 'واتساب'}</span>
              </button>
            </div>

            {busyLabel !== null ? (
              <div
                className="qy-uexp__note qy-uexp__note--info"
                role="status"
                data-testid="unified-export-progress"
              >
                <span>{busyLabel}</span>
              </div>
            ) : null}

            {note !== null ? (
              <div className={`qy-uexp__note qy-uexp__note--${note.tone}`} role="status">
                <span>{note.text}</span>
                {note.whatsappUrl ? (
                  <a href={note.whatsappUrl} target="_blank" rel="noreferrer" className="qy-uexp__wa-link">
                    <MessageCircle size={15} aria-hidden="true" />
                    <span>فتح واتساب</span>
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Live A4 Preview Modal (Standard Reports) */}
      {previewDoc !== null ? (
        <ReportPreviewModal
          doc={previewDoc}
          busy={busy}
          onClose={() => setPreviewDoc(null)}
          onDownloadPdf={() => void executeExport('download', format, previewDoc)}
          saveLabel={formatSaveLabel(format)}
          onShareWhatsapp={() => void executeExport('whatsapp', 'pdf', previewDoc)}
        />
      ) : null}

      {/* Live A4 Preview Modal (Executive Smart Analytics PDF) */}
      {executivePreviewDoc !== null ? (
        <ExecutivePreviewModal
          doc={executivePreviewDoc}
          busy={busy}
          onClose={() => setExecutivePreviewDoc(null)}
          onDownloadPdf={() => void executeExecutiveExport('download', executivePreviewDoc)}
          onShareWhatsapp={() => void executeExecutiveExport('whatsapp', executivePreviewDoc)}
        />
      ) : null}

      {/* Live A4 Preview Modal (Debts & Aging Intelligence PDF) */}
      {debtsPreviewDoc !== null ? (
        <DebtsIntelligencePreviewModal
          doc={debtsPreviewDoc}
          busy={busy}
          onClose={() => setDebtsPreviewDoc(null)}
          onDownloadPdf={() => void executeDebtsIntelExport('download', debtsPreviewDoc)}
          onShareWhatsapp={() => void executeDebtsIntelExport('whatsapp', debtsPreviewDoc)}
        />
      ) : null}

      {/* Live A4 Preview Modal (Cashbox Closure Intelligence PDF — Business Mode Only) */}
      {closurePreviewDoc !== null ? (
        <ClosureIntelligencePreviewModal
          doc={closurePreviewDoc}
          busy={busy}
          onClose={() => setClosurePreviewDoc(null)}
          onDownloadPdf={() => void executeClosureIntelExport('download', closurePreviewDoc)}
          onShareWhatsapp={() => void executeClosureIntelExport('whatsapp', closurePreviewDoc)}
        />
      ) : null}
    </>
  );
}
