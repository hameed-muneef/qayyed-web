/**
 * The small pieces every settings and backup screen is built from.
 *
 * They are the design system in code: one section shape, one field shape, one button, one result line, one
 * empty state. A screen picks a piece and fills it; it does not restyle one. Every class used here lives in
 * src/styles/base.css and every value comes from src/styles/tokens.css.
 */

import type { ChangeEvent, ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import { AmountInput } from '../../components/AmountInput';

export type MessageTone = 'ok' | 'error' | 'info';

export interface Message {
  readonly tone: MessageTone;
  readonly text: string;
}

/** A titled block: the title sits above the card, so a long page has a shape to scan. */
export function Section({
  title,
  hint,
  icon,
  children,
  testId,
}: {
  readonly title: string;
  readonly hint?: string;
  readonly icon?: ReactNode;
  readonly children: ReactNode;
  readonly testId?: string;
}) {
  return (
    <section className="qy-section" data-testid={testId}>
      <header className="qy-section__head">
        {icon === undefined ? null : (
          <span className="qy-section__icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <div className="qy-section__text">
          <h2 className="qy-section__title">{title}</h2>
          {hint === undefined ? null : <p className="qy-section__hint">{hint}</p>}
        </div>
      </header>
      <div className="qy-card qy-stack">{children}</div>
    </section>
  );
}

export function TextField({
  label,
  hint,
  value,
  onChange,
  type = 'text',
  inputMode,
  maxLength,
  placeholder,
  testId,
  dir,
  invalid = false,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly type?: 'text' | 'password' | 'time' | 'date' | 'number';
  readonly inputMode?: 'numeric' | 'decimal' | 'text';
  readonly maxLength?: number;
  readonly placeholder?: string;
  readonly testId?: string;
  readonly dir?: 'ltr' | 'rtl';
  readonly invalid?: boolean;
}) {
  return (
    <label className="qy-field">
      <span className="qy-field__label">{label}</span>
      {inputMode === 'decimal' && type === 'text' ? (
        <AmountInput
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          dir={dir ?? 'ltr'}
          aria-invalid={invalid ? 'true' : undefined}
          data-testid={testId}
          onValueChange={onChange}
        />
      ) : (
        <input
          type={type}
          value={value}
          inputMode={inputMode}
          maxLength={maxLength}
          placeholder={placeholder}
          dir={dir}
          aria-invalid={invalid ? 'true' : undefined}
          data-testid={testId}
          onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
        />
      )}
      {hint === undefined ? null : <span className="qy-field__hint">{hint}</span>}
    </label>
  );
}

export function SelectField({
  label,
  hint,
  value,
  options,
  onChange,
  testId,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly onChange: (next: string) => void;
  readonly testId?: string;
}) {
  return (
    <label className="qy-field">
      <span className="qy-field__label">{label}</span>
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
      {hint === undefined ? null : <span className="qy-field__hint">{hint}</span>}
    </label>
  );
}

/** A checkbox row: the label is the target and the row is tall enough to hit with a thumb. */
export function CheckboxField({
  label,
  checked,
  onChange,
  testId,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly testId?: string;
}) {
  return (
    <label className="qy-check">
      <input
        type="checkbox"
        checked={checked}
        data-testid={testId}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="qy-check__text">{label}</span>
    </label>
  );
}

export function Button({
  children,
  onClick,
  tone = 'primary',
  size = 'md',
  block = false,
  disabled = false,
  testId,
  type = 'button',
  icon,
}: {
  readonly children: ReactNode;
  readonly onClick: () => void;
  readonly tone?: 'primary' | 'tonal' | 'ghost' | 'rust' | 'teal' | 'success';
  readonly size?: 'md' | 'sm';
  readonly block?: boolean;
  readonly disabled?: boolean;
  readonly testId?: string;
  readonly type?: 'button' | 'submit';
  readonly icon?: ReactNode;
}) {
  const classes = ['qy-btn', 'qy-btn--' + tone];
  if (size === 'sm') classes.push('qy-btn--sm');
  if (block) classes.push('qy-btn--block');
  return (
    <button
      className={classes.join(' ')}
      type={type}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
    >
      {icon}
      {children}
    </button>
  );
}

/** A result line: an icon and the word say what happened, so colour is never the only signal. */
export function MessageLine({
  message,
  testId = 'settings-message',
}: {
  readonly message: Message | null;
  readonly testId?: string;
}) {
  if (message === null) return null;
  const Icon = message.tone === 'error' ? AlertCircle : message.tone === 'ok' ? CheckCircle2 : Info;
  const classes = 'qy-message' + (message.tone === 'ok' ? ' qy-message--success' : '');
  const errorClasses = 'qy-message qy-message--error';
  return (
    <p
      className={message.tone === 'error' ? errorClasses : classes}
      role={message.tone === 'error' ? 'alert' : 'status'}
      data-testid={testId}
    >
      <Icon aria-hidden="true" />
      <span>{message.text}</span>
    </p>
  );
}

/** A block that carries a state. Info is a fact, warn is something to act on; both carry an icon and words. */
export function Note({
  children,
  tone = 'info',
}: {
  readonly children: ReactNode;
  readonly tone?: 'info' | 'warn';
}) {
  const Icon = tone === 'warn' ? TriangleAlert : Info;
  return (
    <div className={'qy-notice' + (tone === 'warn' ? ' qy-notice--warning' : '')} role="note">
      <Icon aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

/** What a screen shows when there is nothing in it yet: a shape, a sentence, and the next step. */
export function EmptyState({
  icon,
  title,
  body,
  action,
  testId,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly body?: string;
  readonly action?: ReactNode;
  readonly testId?: string;
}) {
  return (
    <div className="qy-empty" data-testid={testId}>
      <span className="qy-empty__icon" aria-hidden="true">
        {icon}
      </span>
      <p className="qy-empty__title">{title}</p>
      {body === undefined ? null : <p className="qy-empty__body">{body}</p>}
      {action}
    </div>
  );
}

export function Amount({ children }: { readonly children: ReactNode }) {
  return <span className="qy-amount">{children}</span>;
}
