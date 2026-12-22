/** The small pieces every settings section uses. Local to this folder, on the shared design tokens. */

import type { ChangeEvent, ReactNode } from 'react';

export type MessageTone = 'ok' | 'error' | 'info';

export interface Message {
  readonly tone: MessageTone;
  readonly text: string;
}

export function Section({
  title,
  hint,
  children,
  testId,
}: {
  readonly title: string;
  readonly hint?: string;
  readonly children: ReactNode;
  readonly testId?: string;
}) {
  return (
    <section className="qy-card qy-stack" data-testid={testId}>
      <h2>{title}</h2>
      {hint === undefined ? null : <p className="qy-caption">{hint}</p>}
      {children}
    </section>
  );
}

export function TextField({
  label,
  value,
  onChange,
  type = 'text',
  inputMode,
  maxLength,
  placeholder,
  testId,
  dir,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly type?: 'text' | 'password' | 'time' | 'date' | 'number';
  readonly inputMode?: 'numeric' | 'decimal' | 'text';
  readonly maxLength?: number;
  readonly placeholder?: string;
  readonly testId?: string;
  readonly dir?: 'ltr' | 'rtl';
}) {
  return (
    <label className="qy-field">
      <span className="qy-label">{label}</span>
      <input
        type={type}
        value={value}
        inputMode={inputMode}
        maxLength={maxLength}
        placeholder={placeholder}
        dir={dir}
        data-testid={testId}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
      />
    </label>
  );
}

export function SelectField({
  label,
  value,
  options,
  onChange,
  testId,
}: {
  readonly label: string;
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly onChange: (next: string) => void;
  readonly testId?: string;
}) {
  return (
    <label className="qy-field">
      <span className="qy-label">{label}</span>
      <select
        value={value}
        data-testid={testId}
        onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Button({
  children,
  onClick,
  tone = 'primary',
  disabled = false,
  testId,
  type = 'button',
}: {
  readonly children: ReactNode;
  readonly onClick: () => void;
  readonly tone?: 'primary' | 'tonal' | 'rust' | 'teal';
  readonly disabled?: boolean;
  readonly testId?: string;
  readonly type?: 'button' | 'submit';
}) {
  return (
    <button
      className={'qy-btn qy-btn--' + tone}
      type={type}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

/** A result line: the word says what happened, so colour is never the only signal. */
export function MessageLine({
  message,
  testId = 'settings-message',
}: {
  readonly message: Message | null;
  readonly testId?: string;
}) {
  if (message === null) return null;
  if (message.tone === 'error') {
    return (
      <p className="qy-warning" role="alert" data-testid={testId}>
        {message.text}
      </p>
    );
  }
  return (
    <p className={message.tone === 'ok' ? 'qy-chip' : 'qy-caption'} role="status" data-testid={testId}>
      {message.text}
    </p>
  );
}

export function Note({
  children,
  tone = 'info',
}: {
  readonly children: ReactNode;
  readonly tone?: 'info' | 'warn';
}) {
  return <p className={tone === 'warn' ? 'qy-warning' : 'qy-caption'}>{children}</p>;
}

export function Amount({ children }: { readonly children: ReactNode }) {
  return <span className="qy-amount">{children}</span>;
}
