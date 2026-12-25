/**
 * Settings -> Voice Input ("الإدخال الصوتي") section with optional BYOK Groq API key.
 *
 * Key is encrypted locally via Web Crypto AES-256-GCM and never leaves the device except directly to Groq
 * when the user explicitly records audio while online.
 */

import { ChevronDown, Eye, EyeOff, KeyRound, Mic, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  clearGroqApiKey,
  hasGroqApiKey,
  loadGroqApiKey,
  saveGroqApiKey,
  setVoicePreferOffline,
  testGroqApiKey,
  voiceConfigStore,
} from '../../../lib/voiceEntry';
import { Button, CheckboxField, MessageLine, Section, type Message } from '../fields';
import { useStored } from '../hooks';

export function VoiceSettingsSection() {
  const [cfg] = useStored(voiceConfigStore);
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [savedFlag, setSavedFlag] = useState(() => hasGroqApiKey());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  useEffect(() => {
    setSavedFlag(hasGroqApiKey());
  }, [cfg.encryptedKey, cfg.updatedAt]);

  const handleSave = async (): Promise<void> => {
    if (busy) return;
    const trimmed = keyInput.trim();
    if (trimmed === '') {
      setMessage({ tone: 'error', text: 'أدخل مفتاح Groq API أولاً أو اضغط حذف المفتاح.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const ok = await saveGroqApiKey(trimmed);
      if (ok) {
        setSavedFlag(true);
        setKeyInput('');
        setShowKey(false);
        setMessage({ tone: 'ok', text: 'تم حفظ المفتاح مشفّراً محلياً على هذا الجهاز.' });
      } else {
        setMessage({ tone: 'error', text: 'تعذّر تشفير المفتاح على هذا المتصفح.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const candidate = keyInput.trim() !== '' ? keyInput.trim() : ((await loadGroqApiKey()) ?? '');
      const result = await testGroqApiKey(candidate);
      setMessage({ tone: result.ok ? 'ok' : 'error', text: result.message });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = (): void => {
    clearGroqApiKey();
    setKeyInput('');
    setSavedFlag(false);
    setMessage({ tone: 'info', text: 'تم حذف مفتاح Groq. سيعمل الإدخال الصوتي عبر نظام الجهاز مجاناً.' });
  };

  return (
    <Section
      title="الإدخال الصوتي"
      hint="يعمل بلا مفتاح: التعرّف الصوتي من الجهاز، والفهم من قاموس التطبيق. المفتاح يضيف فهماً للجمل الحرة التي لا يعرفها القاموس."
      icon={<Mic size={18} />}
      testId="settings-voice"
    >
      <div className="qy-row">
        <span className="qy-muted">مفتاح Groq للفهم</span>
        <span
          className="qy-inline"
          style={{
            gap: 5,
            fontSize: '0.82rem',
            fontWeight: 700,
            color: savedFlag ? 'var(--qy-success-text)' : 'var(--qy-text-2)',
          }}
          data-testid="voice-key-state"
        >
          <KeyRound size={13} aria-hidden="true" />
          <span>{savedFlag ? 'مربوط — لفهم الجمل الغامضة (مشفّر محلياً)' : 'غير مربوط — القاموس وحده'}</span>
        </span>
      </div>

      <CheckboxField
        label="تفضيل التعرّف الصوتي بدون إنترنت (أوفلاين) دائماً"
        checked={cfg.preferOffline}
        onChange={(checked) => setVoicePreferOffline(checked)}
        testId="settings-voice-offline"
      />

      <details className="qy-more__details" open={savedFlag}>
        <summary className="qy-more__details-summary">
          <span>{savedFlag ? 'إدارة مفتاح Groq المحفوظ' : 'إعداد مفتاح Groq (اختياري لدقة أعلى)'}</span>
          <ChevronDown size={16} className="qy-more__details-chev" aria-hidden="true" />
        </summary>

        <div className="qy-more__details-body">
          <div className="qy-field">
            <label className="qy-field__label" htmlFor="qy-groq-key-input">
              مفتاح Groq API
            </label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                id="qy-groq-key-input"
                className="qy-input"
                type={showKey ? 'text' : 'password'}
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  savedFlag ? '•••••••••••••••••••• (محفوظ — اكتب مفتاحاً جديداً للاستبدال)' : 'gsk_...'
                }
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                data-testid="settings-groq-key"
                style={{ width: '100%', paddingInlineEnd: 42 }}
              />
              <button
                type="button"
                aria-label={showKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
                onClick={() => setShowKey((prev) => !prev)}
                style={{
                  position: 'absolute',
                  insetInlineEnd: 8,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--qy-text-2)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  padding: 4,
                }}
              >
                {showKey ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
              </button>
            </div>
          </div>

          <div className="qy-actions">
            <Button
              tone="tonal"
              onClick={() => void handleTest()}
              disabled={busy}
              testId="settings-groq-test"
            >
              اختبار المفتاح
            </Button>
            <Button onClick={() => void handleSave()} disabled={busy} testId="settings-groq-save">
              حفظ المفتاح
            </Button>
            {savedFlag ? (
              <Button
                tone="rust"
                icon={<Trash2 size={15} aria-hidden="true" />}
                onClick={handleDelete}
                testId="settings-groq-delete"
              >
                حذف المفتاح
              </Button>
            ) : null}
          </div>

          <MessageLine message={message} testId="settings-voice-message" />

          <div
            className="qy-stack"
            style={{
              gap: 6,
              padding: 12,
              background: 'var(--qy-surface-2)',
              border: '1px solid var(--qy-border)',
              borderRadius: 12,
            }}
          >
            <strong style={{ fontSize: '0.82rem', color: 'var(--qy-text)' }}>
              كيف تحصل على مفتاح مجاني في 3 خطوات:
            </strong>
            <ol
              style={{
                margin: 0,
                paddingInlineStart: 18,
                fontSize: '0.79rem',
                color: 'var(--qy-text-2)',
                lineHeight: 1.65,
              }}
            >
              <li>
                افتح{' '}
                <a
                  href="https://console.groq.com/keys"
                  target="_blank"
                  rel="noreferrer"
                  dir="ltr"
                  style={{ color: 'var(--qy-primary)', fontWeight: 700 }}
                >
                  console.groq.com/keys
                </a>{' '}
                وأنشئ حساباً مجاناً.
              </li>
              <li>اضغط Create API Key ثم انسخ المفتاح الذي يظهر مرة واحدة.</li>
              <li>الصقه في الحقل أعلاه واضغط «اختبار المفتاح» ثم «حفظ المفتاح».</li>
            </ol>
          </div>
        </div>
      </details>
    </Section>
  );
}
