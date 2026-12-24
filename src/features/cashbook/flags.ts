import { currencyOf } from '../../domain/currencies';

/**
 * Full Arabic display name for any currency code (never falls back to short codes when known).
 */
export function fullCurrencyName(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}

/**
 * Regional flag emoji per currency code for compact circular currency pill badges.
 */
const FLAG_MAP: Readonly<Record<string, string>> = {
  YER: '🇾🇪',
  SAR: '🇸🇦',
  EGP: '🇪🇬',
  AED: '🇦🇪',
  QAR: '🇶🇦',
  KWD: '🇰🇼',
  BHD: '🇧🇭',
  OMR: '🇴🇲',
  JOD: '🇯🇴',
  IQD: '🇮🇶',
  LYD: '🇱🇾',
  TND: '🇹🇳',
  DZD: '🇩🇿',
  MAD: '🇲🇦',
  SDG: '🇸🇩',
  SYP: '🇸🇾',
  LBP: '🇱🇧',
  MRU: '🇲🇷',
  SOS: '🇸🇴',
  DJF: '🇩🇯',
  KMF: '🇰🇲',
  TRY: '🇹🇷',
  IRR: '🇮🇷',
  PKR: '🇵🇰',
  INR: '🇮🇳',
  BDT: '🇧🇩',
  LKR: '🇱🇰',
  NPR: '🇳🇵',
  AFN: '🇦🇫',
  USD: '🇺🇸',
  EUR: '🇪🇺',
  GBP: '🇬🇧',
  JPY: '🇯🇵',
  CNY: '🇨🇳',
  KRW: '🇰🇷',
  CAD: '🇨🇦',
  AUD: '🇦🇺',
  NZD: '🇳🇿',
  CHF: '🇨🇭',
};

export function currencyFlag(code: string): string {
  return FLAG_MAP[code] ?? '🌐';
}
