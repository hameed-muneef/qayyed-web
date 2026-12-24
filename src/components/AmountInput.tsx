import { Calculator } from 'lucide-react';
import {
  forwardRef,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from 'react';
import { evaluateAmountExpression, hasMathExpression, normalizeExpressionText } from './amountCalc';
import {
  caretAfterFormatting,
  deleteAdjacentDigitForComma,
  formatAmountInputDisplay,
  stripAmountFormatting,
} from './amountFormat';
import './amountInput.css';

export interface AmountInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type'
> {
  /** Clean unformatted numeric value (or math expression while typing) stored in form state. */
  readonly value: string;
  /** Called with the clean value (no commas) on every user edit or calculator evaluation. */
  readonly onValueChange: (rawValue: string) => void;
  /** Enable inline arithmetic expression parsing & compact calculator keypad. Default: false. */
  readonly calculator?: boolean;
  /** Currency minor exponent for exact integer rounding of calculator expressions. Default: 2. */
  readonly exponent?: number;
}

function sanitizeExprTyping(raw: string): string {
  const normalized = normalizeExpressionText(raw);
  let out = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]!;
    if (
      (ch >= '0' && ch <= '9') ||
      ch === '.' ||
      ch === '+' ||
      ch === '-' ||
      ch === '*' ||
      ch === '/' ||
      ch === '(' ||
      ch === ')'
    ) {
      out += ch;
    }
  }
  return out;
}

function prettyExprDisplay(raw: string): string {
  return raw.replace(/\*/g, '×').replace(/\//g, '÷');
}

/**
 * Shared numeric amount input that renders thousands separators visually while keeping the underlying
 * form state strictly free of commas. When `calculator` is enabled, users can also enter arithmetic
 * expressions (e.g. `150+75×2`) or open a compact keypad, evaluated in exact integer Minor units.
 */
export const AmountInput = forwardRef<HTMLInputElement, AmountInputProps>(function AmountInput(
  {
    value,
    onValueChange,
    calculator = false,
    exponent = 2,
    inputMode = 'decimal',
    dir = 'ltr',
    autoComplete = 'off',
    onBlur,
    onKeyDown,
    ...rest
  },
  forwardedRef,
) {
  const innerRef = useRef<HTMLInputElement | null>(null);
  const pendingCaretRef = useRef<number | null>(null);
  const [padOpen, setPadOpen] = useState(false);

  const isExpression = calculator && hasMathExpression(value);

  const displayValue = useMemo(() => {
    if (isExpression) return prettyExprDisplay(value);
    return formatAmountInputDisplay(value);
  }, [value, isExpression]);

  const previewEval = useMemo(() => {
    if (!isExpression) return null;
    return evaluateAmountExpression(value, exponent);
  }, [isExpression, value, exponent]);

  const setRefs = (node: HTMLInputElement | null): void => {
    innerRef.current = node;
    if (typeof forwardedRef === 'function') {
      forwardedRef(node);
    } else if (forwardedRef !== null) {
      forwardedRef.current = node;
    }
  };

  useLayoutEffect(() => {
    const el = innerRef.current;
    const caret = pendingCaretRef.current;
    if (el === null || caret === null) return;
    pendingCaretRef.current = null;
    if (document.activeElement === el) {
      try {
        el.setSelectionRange(caret, caret);
      } catch {
        // Ignore browsers that reject setSelectionRange in certain input states.
      }
    }
  }, [displayValue]);

  const applyEvaluated = (): boolean => {
    if (!isExpression) return false;
    const res = evaluateAmountExpression(value, exponent);
    if (res === null) return false;
    onValueChange(res.plainText);
    return true;
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const el = event.currentTarget;
    const typed = el.value;
    const cursor = el.selectionEnd ?? typed.length;

    if (calculator && /[+\-*×/÷()=]/.test(typed)) {
      if (typed.endsWith('=')) {
        const exprPart = sanitizeExprTyping(typed.slice(0, -1));
        const res = evaluateAmountExpression(exprPart, exponent);
        if (res !== null) {
          onValueChange(res.plainText);
          return;
        }
        onValueChange(exprPart);
        return;
      }
      onValueChange(sanitizeExprTyping(typed));
      return;
    }

    const clean = stripAmountFormatting(typed);
    const nextDisplay = formatAmountInputDisplay(clean);
    pendingCaretRef.current = caretAfterFormatting(typed, cursor, nextDisplay);
    onValueChange(clean);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (calculator && isExpression && (event.key === 'Enter' || event.key === '=')) {
      if (applyEvaluated()) {
        event.preventDefault();
        return;
      }
    }
    if (!isExpression && (event.key === 'Backspace' || event.key === 'Delete')) {
      const el = event.currentTarget;
      if (el.selectionStart !== null && el.selectionStart === el.selectionEnd) {
        const adj = deleteAdjacentDigitForComma(
          displayValue,
          el.selectionStart,
          event.key === 'Backspace' ? 'backward' : 'forward',
        );
        if (adj !== null) {
          event.preventDefault();
          pendingCaretRef.current = adj.nextCaret;
          onValueChange(adj.nextRaw);
          return;
        }
      }
    }
    onKeyDown?.(event);
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>): void => {
    if (calculator && isExpression) {
      applyEvaluated();
    }
    onBlur?.(event);
  };

  const appendToken = (token: string): void => {
    if (token === 'C') {
      onValueChange('');
      return;
    }
    if (token === 'BACK') {
      onValueChange(value.slice(0, -1));
      return;
    }
    if (token === '=') {
      applyEvaluated();
      setPadOpen(false);
      return;
    }
    onValueChange(sanitizeExprTyping(value + token));
  };

  const inputEl = (
    <input
      {...rest}
      ref={setRefs}
      type="text"
      inputMode={calculator && padOpen ? 'none' : inputMode}
      dir={dir}
      autoComplete={autoComplete}
      value={displayValue}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
    />
  );

  if (!calculator) return inputEl;

  return (
    <div className="qy-amt-wrap">
      <div className="qy-amt-field-row qy-amt-field-row--with-calc">
        {inputEl}
        <button
          type="button"
          className="qy-amt-calc-toggle"
          aria-label="آلة حاسبة مدمجة"
          aria-pressed={padOpen}
          title="آلة حاسبة مدمجة"
          data-testid="amount-calc-toggle"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setPadOpen((prev) => !prev)}
        >
          <Calculator size={15} aria-hidden="true" />
        </button>
      </div>

      {isExpression && previewEval !== null ? (
        <button
          type="button"
          className="qy-amt-calc-preview"
          data-testid="amount-calc-preview"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            applyEvaluated();
            setPadOpen(false);
          }}
        >
          <span>نتيجة الحساب (اضغط للتطبيق)</span>
          <strong dir="ltr">= {formatAmountInputDisplay(previewEval.plainText)}</strong>
        </button>
      ) : null}

      {padOpen ? (
        <div
          className="qy-amt-calc-pad"
          role="group"
          aria-label="لوحة الآلة الحاسبة"
          data-testid="amount-calc-pad"
        >
          {[
            '7',
            '8',
            '9',
            '+',
            'C',
            '4',
            '5',
            '6',
            '-',
            'BACK',
            '1',
            '2',
            '3',
            '*',
            '(',
            '0',
            '.',
            '/',
            ')',
            '=',
          ].map((key) => {
            const label =
              key === '*' ? '×' : key === '/' ? '÷' : key === '-' ? '−' : key === 'BACK' ? '⌫' : key;
            const cls =
              key === '='
                ? 'qy-amt-calc-key qy-amt-calc-key--eq'
                : key === 'C'
                  ? 'qy-amt-calc-key qy-amt-calc-key--clear'
                  : key === '+' || key === '-' || key === '*' || key === '/'
                    ? 'qy-amt-calc-key qy-amt-calc-key--op'
                    : 'qy-amt-calc-key';
            return (
              <button
                key={key}
                type="button"
                className={cls}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => appendToken(key)}
              >
                {label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
});
