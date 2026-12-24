/**
 * Safe inline calculator for amount inputs.
 *
 * Parses simple arithmetic expressions (+, -, *, ×, /, ÷, parentheses) without eval/Function.
 * Computation uses exact rational BigInt arithmetic (num / den) and rounds half-up directly to
 * integer Minor units for the target currency exponent — zero IEEE-754 floating-point drift.
 */

import { amountTextPlain, type Minor } from '../domain/money';
import { normalizeAmountDigits } from './amountFormat';

interface Rational {
  readonly num: bigint;
  readonly den: bigint; // always > 0n
}

function absBig(x: bigint): bigint {
  return x < 0n ? -x : x;
}

function gcdBig(a: bigint, b: bigint): bigint {
  let x = absBig(a);
  let y = absBig(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function makeRat(num: bigint, den: bigint): Rational {
  if (den === 0n) throw new Error('DIV_ZERO');
  const sign = den < 0n ? -1n : 1n;
  const n = num * sign;
  const d = den * sign;
  const g = gcdBig(n, d);
  return { num: n / g, den: d / g };
}

function addRat(a: Rational, b: Rational): Rational {
  return makeRat(a.num * b.den + b.num * a.den, a.den * b.den);
}

function subRat(a: Rational, b: Rational): Rational {
  return makeRat(a.num * b.den - b.num * a.den, a.den * b.den);
}

function mulRat(a: Rational, b: Rational): Rational {
  return makeRat(a.num * b.num, a.den * b.den);
}

function divRat(a: Rational, b: Rational): Rational {
  if (b.num === 0n) throw new Error('DIV_ZERO');
  return makeRat(a.num * b.den, a.den * b.num);
}

type Token =
  | { readonly type: 'num'; readonly value: Rational }
  | { readonly type: 'op'; readonly value: '+' | '-' | '*' | '/' }
  | { readonly type: 'lparen' }
  | { readonly type: 'rparen' };

/** Normalizes Arabic-Indic digits, Arabic operators, and strips display commas/whitespace. */
export function normalizeExpressionText(raw: string): string {
  return normalizeAmountDigits(raw)
    .replace(/,/g, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\s+/g, '');
}

/** True when the input contains an arithmetic operator (not just a single number). */
export function hasMathExpression(raw: string): boolean {
  const clean = normalizeExpressionText(raw);
  if (clean.length < 2) return false;
  return /[+\-*/()]/.test(clean.slice(1)) || clean.includes('(') || clean.includes(')');
}

function parseNumberLiteral(text: string): Rational | null {
  if (!/^\d+(?:\.\d*)?$|^\.\d+$/.test(text)) return null;
  const parts = text.split('.');
  const intPart = parts[0] ?? '0';
  const fracPart = parts[1] ?? '';
  if (intPart.length + fracPart.length > 18) return null;
  const digits = (intPart === '' ? '0' : intPart) + fracPart;
  const num = BigInt(digits);
  const den = 10n ** BigInt(fracPart.length);
  return makeRat(num, den);
}

function tokenize(expr: string): readonly Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i]!;
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let j = i;
      let dots = 0;
      while (j < expr.length) {
        const c = expr[j]!;
        if (c >= '0' && c <= '9') {
          j += 1;
        } else if (c === '.' && dots === 0) {
          dots = 1;
          j += 1;
        } else {
          break;
        }
      }
      const rat = parseNumberLiteral(expr.slice(i, j));
      if (rat === null) return null;
      tokens.push({ type: 'num', value: rat });
      i = j;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    return null;
  }
  return tokens;
}

class Parser {
  private pos = 0;
  constructor(private readonly tokens: readonly Token[]) {}

  parse(): Rational | null {
    if (this.tokens.length === 0) return null;
    try {
      const value = this.parseAddSub();
      if (value === null || this.pos !== this.tokens.length) return null;
      return value;
    } catch {
      return null;
    }
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private parseAddSub(): Rational | null {
    let left = this.parseMulDiv();
    if (left === null) return null;
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        this.pos += 1;
        const right = this.parseMulDiv();
        if (right === null) return null;
        left = tok.value === '+' ? addRat(left, right) : subRat(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(): Rational | null {
    let left = this.parseUnary();
    if (left === null) return null;
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        this.pos += 1;
        const right = this.parseUnary();
        if (right === null) return null;
        left = tok.value === '*' ? mulRat(left, right) : divRat(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): Rational | null {
    const tok = this.peek();
    if (tok?.type === 'op' && tok.value === '+') {
      this.pos += 1;
      return this.parseUnary();
    }
    if (tok?.type === 'op' && tok.value === '-') {
      this.pos += 1;
      const inner = this.parseUnary();
      if (inner === null) return null;
      return makeRat(-inner.num, inner.den);
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Rational | null {
    const tok = this.peek();
    if (tok === undefined) return null;
    if (tok.type === 'num') {
      this.pos += 1;
      return tok.value;
    }
    if (tok.type === 'lparen') {
      this.pos += 1;
      const inner = this.parseAddSub();
      if (inner === null) return null;
      const close = this.peek();
      if (close?.type !== 'rparen') return null;
      this.pos += 1;
      return inner;
    }
    return null;
  }
}

export interface CalcEvaluation {
  readonly minor: Minor;
  readonly plainText: string;
}

const MAX_SAFE_MINOR = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Evaluates a math expression and rounds half-up to the target currency exponent's integer Minor unit.
 * Returns null if the expression is incomplete, invalid, negative, divides by zero, or overflows.
 */
export function evaluateAmountExpression(raw: string, exponent: number): CalcEvaluation | null {
  const clean = normalizeExpressionText(raw);
  if (clean === '') return null;
  const tokens = tokenize(clean);
  if (tokens === null || tokens.length === 0) return null;
  const rat = new Parser(tokens).parse();
  if (rat === null) return null;
  if (rat.num < 0n) return null;

  const scale = 10n ** BigInt(Math.max(0, Math.min(6, Math.trunc(exponent))));
  const scaledNum = rat.num * scale;
  // Half-up rounding in exact BigInt: floor((2 * scaledNum + den) / (2 * den))
  const rounded = (2n * scaledNum + rat.den) / (2n * rat.den);
  if (rounded > MAX_SAFE_MINOR) return null;

  const minor = Number(rounded) as Minor;
  return {
    minor,
    plainText: amountTextPlain(minor, exponent),
  };
}
