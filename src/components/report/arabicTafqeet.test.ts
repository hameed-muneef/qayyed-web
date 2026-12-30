import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import { amountInArabicWords, integerToArabicWords } from './arabicTafqeet';

describe('Arabic Tafqeet (التفقيط العربي)', () => {
  it('converts cardinal integers across all Arabic grammatical bands accurately', () => {
    expect(integerToArabicWords(0)).toBe('صفر');
    expect(integerToArabicWords(1)).toBe('واحد');
    expect(integerToArabicWords(2)).toBe('اثنان');
    expect(integerToArabicWords(5)).toBe('خمسة');
    expect(integerToArabicWords(11)).toBe('أحد عشر');
    expect(integerToArabicWords(12)).toBe('اثنا عشر');
    expect(integerToArabicWords(25)).toBe('خمسة وعشرون');
    expect(integerToArabicWords(100)).toBe('مائة');
    expect(integerToArabicWords(200)).toBe('مائتان');
    expect(integerToArabicWords(350)).toBe('ثلاثمائة وخمسون');
    expect(integerToArabicWords(1000)).toBe('ألف');
    expect(integerToArabicWords(2000)).toBe('ألفان');
    expect(integerToArabicWords(3000)).toBe('ثلاثة آلاف');
    expect(integerToArabicWords(12450)).toBe('اثنا عشر ألف وأربعمائة وخمسون');
    expect(integerToArabicWords(1000000)).toBe('مليون');
    expect(integerToArabicWords(2500000)).toBe('مليونان وخمسمائة ألف');
  });

  it('formats whole and fractional Minor amounts for Qayyed currencies cleanly', () => {
    // Zero
    expect(amountInArabicWords(minor(0), 'YER')).toBe('صفر ريال يمني لا غير');

    // Whole SAR (exponent 2): 1,250.00 SAR -> 125000 minor
    expect(amountInArabicWords(minor(125000), 'SAR')).toBe('ألف ومائتان وخمسون ريالاً سعودياً فقط لا غير');

    // Fractional SAR: 1,250.50 SAR -> 125050 minor
    expect(amountInArabicWords(minor(125050), 'SAR')).toBe(
      'ألف ومائتان وخمسون ريالاً سعودياً وخمسون هللة فقط لا غير',
    );

    // Whole USD: 2.00 USD -> 200 minor (dual)
    expect(amountInArabicWords(minor(200), 'USD')).toBe('دولاران أمريكيان فقط لا غير');

    // Small count (3-10 plural): 5.00 USD -> 500 minor
    expect(amountInArabicWords(minor(500), 'USD')).toBe('خمسة دولارات أمريكية فقط لا غير');

    // Fractional only: 0.75 USD -> 75 minor
    expect(amountInArabicWords(minor(75), 'USD')).toBe('خمسة وسبعون سنتاً فقط لا غير');

    // Negative amounts use absolute value with Arabic deficit wording
    expect(amountInArabicWords(minor(-10000), 'SAR')).toBe('عجز مائة ريال سعودي فقط لا غير');
  });
});
