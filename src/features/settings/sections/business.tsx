/** The book's identity: its name, country, currency, and optional invoice/statement branding. */

import { ArrowLeftRight, ChevronDown, ImagePlus, Save, Store, Trash2, User } from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { CURRENCIES } from '../../../domain/currencies';
import { syncActiveBookMeta } from '../../../lib/books';
import { brandingStore, compressLogoFile } from '../branding';
import { COUNTRIES } from '../countries';
import { Button, MessageLine, Section, SelectField, TextField, type Message } from '../fields';
import { useStored } from '../hooks';
import { baseCurrencyOf, buildProfile } from '../rules';
import { businessStore, prefsStore } from '../store';
import { refusal, s } from '../strings';

const COUNTRY_OPTIONS = [
  { value: '', label: '— اختر البلد —' },
  ...COUNTRIES.map((country) => ({ value: country.code, label: country.nameAr })),
];

const BOOK_CURRENCY_OPTIONS = [
  { value: '', label: 'عملة البلد' },
  ...CURRENCIES.map((currency) => ({ value: currency.code, label: currency.code + ' — ' + currency.nameAr })),
];

const DISPLAY_CURRENCY_OPTIONS = [
  { value: '', label: 'نفس عملة الدفتر' },
  ...CURRENCIES.map((currency) => ({ value: currency.code, label: currency.code + ' — ' + currency.nameAr })),
];

export function BusinessSection() {
  const [profile, writeProfile] = useStored(businessStore);
  const [prefs, writePrefs] = useStored(prefsStore);
  const [branding, writeBranding] = useStored(brandingStore);
  const [name, setName] = useState(profile.name);
  const [registry, setRegistry] = useState(profile.registry ?? '');
  const [country, setCountry] = useState(profile.country);
  const [defaultCurrency, setDefaultCurrency] = useState(profile.defaultCurrency);
  const [fxBase, setFxBase] = useState(profile.fxBase);
  const [phone, setPhone] = useState(branding.phone);
  const [address, setAddress] = useState(branding.address);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(branding.logoDataUrl);
  const [stampDataUrl, setStampDataUrl] = useState<string | null>(branding.stampDataUrl ?? null);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(branding.signatureDataUrl ?? null);
  const [paymentDetails, setPaymentDetails] = useState(branding.paymentDetails ?? '');
  const [defaultFooterNote, setDefaultFooterNote] = useState(branding.defaultFooterNote ?? '');
  const [message, setMessage] = useState<Message | null>(null);

  useEffect(() => {
    setName(profile.name);
    setRegistry(profile.registry ?? '');
    setCountry(profile.country);
    setDefaultCurrency(profile.defaultCurrency);
    setFxBase(profile.fxBase);
  }, [profile]);

  useEffect(() => {
    setPhone(branding.phone);
    setAddress(branding.address);
    setLogoDataUrl(branding.logoDataUrl);
    setStampDataUrl(branding.stampDataUrl ?? null);
    setSignatureDataUrl(branding.signatureDataUrl ?? null);
    setPaymentDetails(branding.paymentDetails ?? '');
    setDefaultFooterNote(branding.defaultFooterNote ?? '');
  }, [branding]);

  const isPersonal = prefs.mode === 'personal';

  const onImageUpload = async (
    event: ChangeEvent<HTMLInputElement>,
    setter: (value: string | null) => void,
    maxDim: number,
    errorText: string,
  ): Promise<void> => {
    const file = event.target.files?.[0];
    if (file === undefined) return;
    try {
      const compressed = await compressLogoFile(file, maxDim);
      setter(compressed);
    } catch {
      setMessage({ tone: 'error', text: errorText });
    }
  };

  const save = (): void => {
    const result = buildProfile(
      profile,
      { name, registry: isPersonal ? '' : registry, country, defaultCurrency, fxBase },
      Date.now(),
    );
    if (!result.ok) {
      setMessage({ tone: 'error', text: refusal[result.reason] });
      return;
    }
    writeProfile(result.value);
    if (!isPersonal) {
      writeBranding({
        ...branding,
        phone: phone.trim().slice(0, 32),
        address: address.trim().slice(0, 140),
        logoDataUrl,
        stampDataUrl,
        signatureDataUrl,
        paymentDetails: paymentDetails.trim().slice(0, 180),
        defaultFooterNote: defaultFooterNote.trim().slice(0, 200),
      });
    }
    syncActiveBookMeta({
      name: result.value.name,
      mode: prefs.mode,
      country: result.value.country,
      currency: baseCurrencyOf(result.value),
      createdAt: result.value.createdAt,
    });
    setName(result.value.name);
    setRegistry(result.value.registry ?? '');
    setMessage({ tone: 'ok', text: isPersonal ? 'حُفظت بيانات الدفتر الشخصي.' : s.profileSaved });
  };

  const convertCurrentBookMode = (): void => {
    const target = prefs.mode === 'business' ? 'personal' : 'business';
    writePrefs({ ...prefs, mode: target });
    syncActiveBookMeta({
      name: profile.name,
      mode: target,
      country: profile.country,
      currency: baseCurrencyOf(profile),
      createdAt: profile.createdAt,
    });
    setMessage({
      tone: 'ok',
      text:
        target === 'personal'
          ? 'تم تحويل هذا الدفتر إلى الوضع الشخصي مع بقاء جميع قيودك محفوظة.'
          : 'تم تحويل هذا الدفتر إلى الوضع التجاري مع بقاء جميع قيودك محفوظة.',
    });
  };

  return (
    <Section
      title={isPersonal ? 'بيانات الدفتر الشخصي' : 'بيانات المتجر والدفتر'}
      icon={isPersonal ? <User size={18} /> : <Store size={18} />}
      testId="settings-business"
    >
      <TextField
        label={isPersonal ? 'اسم الدفتر' : s.profileName}
        value={name}
        onChange={setName}
        maxLength={60}
        placeholder={isPersonal ? 'مثال: مصاريفي الشخصية' : 'مثال: متجر النور'}
        testId="settings-business-name"
      />

      <div className="qy-grid-2">
        <SelectField
          label={s.profileCountry}
          value={country}
          options={COUNTRY_OPTIONS}
          onChange={setCountry}
          testId="settings-business-country"
        />
        <SelectField
          label={s.profileDefaultCurrency}
          value={defaultCurrency}
          options={BOOK_CURRENCY_OPTIONS}
          onChange={setDefaultCurrency}
          testId="settings-business-currency"
        />
      </div>

      <details className="qy-more__details">
        <summary className="qy-more__details-summary">
          <span>
            {isPersonal
              ? 'خيارات إضافية (عملة العرض وتحويل نوع الدفتر)'
              : 'ترويسة التقارير والشعار وخيارات إضافية (اختياري)'}
          </span>
          <ChevronDown size={16} className="qy-more__details-chev" aria-hidden="true" />
        </summary>
        <div className="qy-more__details-body">
          <SelectField
            label={s.profileDisplayCurrency}
            hint={s.profileDisplayHint}
            value={fxBase}
            options={DISPLAY_CURRENCY_OPTIONS}
            onChange={setFxBase}
            testId="settings-business-display"
          />

          {isPersonal ? null : (
            <div className="qy-stack" data-testid="settings-branding">
              <TextField
                label={s.profileRegistry}
                hint={s.profileRegistryHint}
                value={registry}
                onChange={setRegistry}
                maxLength={25}
                testId="settings-business-registry"
              />
              <div className="qy-grid-2">
                <TextField
                  label="هاتف المتجر"
                  value={phone}
                  onChange={setPhone}
                  maxLength={32}
                  dir="ltr"
                  testId="settings-branding-phone"
                />
                <TextField
                  label="عنوان المتجر"
                  value={address}
                  onChange={setAddress}
                  maxLength={140}
                  testId="settings-branding-address"
                />
              </div>
              <div className="qy-inline">
                {logoDataUrl !== null ? (
                  <img className="qy-brand-logo" src={logoDataUrl} alt="شعار المتجر" />
                ) : null}
                <label className="qy-btn qy-btn--tonal qy-btn--sm" style={{ cursor: 'pointer' }}>
                  <ImagePlus size={16} aria-hidden="true" />
                  <span>{logoDataUrl === null ? 'إضافة شعار المتجر' : 'تغيير الشعار'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    data-testid="settings-branding-logo"
                    onChange={(e) =>
                      void onImageUpload(e, setLogoDataUrl, 256, 'تعذّر قراءة صورة الشعار. جرّب صورة أخرى.')
                    }
                  />
                </label>
                {logoDataUrl !== null ? (
                  <button
                    type="button"
                    className="qy-btn qy-btn--ghost qy-btn--sm"
                    onClick={() => setLogoDataUrl(null)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    <span>إزالة</span>
                  </button>
                ) : null}
              </div>

              <div className="qy-inline">
                {stampDataUrl !== null ? (
                  <img className="qy-brand-logo" src={stampDataUrl} alt="ختم المنشأة" />
                ) : null}
                <label className="qy-btn qy-btn--tonal qy-btn--sm" style={{ cursor: 'pointer' }}>
                  <ImagePlus size={16} aria-hidden="true" />
                  <span>{stampDataUrl === null ? 'رفع ختم المنشأة الرقمي' : 'تغيير الختم'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    data-testid="settings-branding-stamp"
                    onChange={(e) =>
                      void onImageUpload(e, setStampDataUrl, 256, 'تعذّر قراءة صورة الختم. جرّب صورة أخرى.')
                    }
                  />
                </label>
                {stampDataUrl !== null ? (
                  <button
                    type="button"
                    className="qy-btn qy-btn--ghost qy-btn--sm"
                    onClick={() => setStampDataUrl(null)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    <span>إزالة</span>
                  </button>
                ) : null}
              </div>

              <div className="qy-inline">
                {signatureDataUrl !== null ? (
                  <img className="qy-brand-logo" src={signatureDataUrl} alt="توقيع المسؤول" />
                ) : null}
                <label className="qy-btn qy-btn--tonal qy-btn--sm" style={{ cursor: 'pointer' }}>
                  <ImagePlus size={16} aria-hidden="true" />
                  <span>{signatureDataUrl === null ? 'رفع توقيع المسؤول الرقمي' : 'تغيير التوقيع'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    data-testid="settings-branding-signature"
                    onChange={(e) =>
                      void onImageUpload(
                        e,
                        setSignatureDataUrl,
                        320,
                        'تعذّر قراءة صورة التوقيع. جرّب صورة أخرى.',
                      )
                    }
                  />
                </label>
                {signatureDataUrl !== null ? (
                  <button
                    type="button"
                    className="qy-btn qy-btn--ghost qy-btn--sm"
                    onClick={() => setSignatureDataUrl(null)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    <span>إزالة</span>
                  </button>
                ) : null}
              </div>

              <TextField
                label="بيانات التحويل البنكي / المحفظة (تظهر أسفل الكشوفات)"
                value={paymentDetails}
                onChange={setPaymentDetails}
                maxLength={180}
                placeholder="مثال: الكريمي 123456789 · جوالي 777XXXXXX"
                testId="settings-branding-payment"
              />
              <TextField
                label="ملاحظة افتراضية أسفل الكشوفات"
                value={defaultFooterNote}
                onChange={setDefaultFooterNote}
                maxLength={200}
                placeholder="مثال: يرجى مراجعة الكشف والإفادة بأي ملاحظة خلال 7 أيام"
                testId="settings-branding-footer-note"
              />
            </div>
          )}

          <div className="qy-more__convert-row">
            <Button
              tone="ghost"
              size="sm"
              icon={<ArrowLeftRight size={14} aria-hidden="true" />}
              onClick={convertCurrentBookMode}
              testId="settings-convert-current-mode"
            >
              {isPersonal
                ? 'تحويل هذا الدفتر نفسه إلى «تجاري» دون إنشاء دفتر جديد'
                : 'تحويل هذا الدفتر نفسه إلى «شخصي» دون إنشاء دفتر جديد'}
            </Button>
          </div>
        </div>
      </details>

      <MessageLine message={message} testId="settings-business-message" />
      <Button
        onClick={save}
        block
        icon={<Save size={18} aria-hidden="true" />}
        testId="settings-business-save"
      >
        {s.profileSave}
      </Button>
    </Section>
  );
}
