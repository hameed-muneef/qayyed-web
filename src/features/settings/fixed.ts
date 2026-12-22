/**
 * Exact arithmetic on decimal digit strings.
 *
 * A rate times an amount can leave the range where a JavaScript number is still an exact integer
 * (2^53), and money never rounds through a float. So the one multiplication that matters, amount × rate,
 * is done here on digit strings: exact product, then one division by a power of ten with one rounding rule.
 *
 * Nothing here knows what a currency is; the caller supplies the exponents.
 */

/** The product of two non-negative integers written in decimal, as decimal digits. */
export function multiplyDigits(a: string, b: string): string {
  const left = digitsOf(a);
  const right = digitsOf(b);
  if (left.length === 0 || right.length === 0) return '0';
  const out = new Array<number>(left.length + right.length).fill(0);
  for (let i = left.length - 1; i >= 0; i -= 1) {
    const x = left[i] ?? 0;
    for (let j = right.length - 1; j >= 0; j -= 1) {
      const y = right[j] ?? 0;
      const at = i + j + 1;
      const sum = (out[at] ?? 0) + x * y;
      out[at] = sum % 10;
      out[i + j] = (out[i + j] ?? 0) + Math.floor(sum / 10);
    }
  }
  return trimZeros(out.join(''));
}

/** Append `count` zeros, which multiplies by 10^count without touching the digits. */
export function timesPowerOfTen(digits: string, count: number): string {
  if (count < 0 || !Number.isInteger(count)) throw new RangeError('count must be a whole number of digits');
  if (digits === '0') return '0';
  return digits + '0'.repeat(count);
}

/**
 * Divide a non-negative decimal digit string by 10^power, rounding half away from zero.
 * `power` 0 returns the digits unchanged.
 */
export function divideByPowerOfTen(digits: string, power: number): string {
  if (power < 0 || !Number.isInteger(power)) throw new RangeError('power must be a whole number of digits');
  const clean = trimZeros(digits);
  if (power === 0) return clean;
  if (clean.length <= power) {
    // Every digit is below the decimal point: the whole part is 0 and the first dropped digit decides.
    const padded = clean.padStart(power, '0');
    const first = Number(padded.charAt(0));
    return first >= 5 ? '1' : '0';
  }
  const kept = clean.slice(0, clean.length - power);
  const first = Number(clean.charAt(clean.length - power));
  if (first < 5) return kept;
  return increment(kept);
}

function increment(digits: string): string {
  const out = digits.split('');
  let index = out.length - 1;
  while (index >= 0) {
    const digit = Number(out[index]);
    if (digit < 9) {
      out[index] = String(digit + 1);
      return out.join('');
    }
    out[index] = '0';
    index -= 1;
  }
  return '1' + out.join('');
}

function digitsOf(text: string): number[] {
  const trimmed = trimZeros(text);
  if (trimmed === '0') return [];
  const out: number[] = [];
  for (const char of trimmed) {
    const digit = Number(char);
    if (!Number.isInteger(digit) || digit < 0 || digit > 9)
      throw new RangeError('not a decimal digit: ' + char);
    out.push(digit);
  }
  return out;
}

export function trimZeros(digits: string): string {
  let start = 0;
  while (start < digits.length - 1 && digits.charAt(start) === '0') start += 1;
  const trimmed = digits.slice(start);
  return trimmed === '' ? '0' : trimmed;
}

/** The number a digit string stands for, or null when it is outside the exact integer range. */
export function toSafeNumber(digits: string): number | null {
  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : null;
}
