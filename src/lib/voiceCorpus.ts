/**
 * The sentences a Yemeni merchant actually says, in three dialects, with what each one means.
 *
 * This is the ground truth the parser is measured against: what the merchant meant, not what the parser happens
 * to answer. An entry marked `kind: null` is one where guessing would be worse than asking, and the parser is
 * expected to leave it open.
 */
export type CorpusDialect = 'يمني' | 'مصري' | 'خليجي';

export interface CorpusCase {
  readonly text: string;
  readonly dialect: CorpusDialect;
  /** The kind a merchant means, or null when the sentence must not decide one. */
  readonly kind: 'EXPENSE' | 'INCOME' | 'DEBT' | 'PAYMENT' | null;
  readonly side?: 'RECEIVABLE' | 'PAYABLE';
  /** Only asserted when the sentence states the figure without ambiguity. */
  readonly amount?: string;
  readonly currency?: string;
  /** Only asserted when a name follows a marker the parser knows. */
  readonly party?: string;
}

const YEMENI: readonly CorpusCase[] = [
  // مصروف
  { text: 'صرفت 500 ريال يمني بنزين', dialect: 'يمني', kind: 'EXPENSE', amount: '500', currency: 'YER' },
  { text: 'شريت مقاضي 3000 ريال', dialect: 'يمني', kind: 'EXPENSE', amount: '3000', currency: 'YER' },
  { text: 'دفعت إيجار 50 ألف ريال يمني', dialect: 'يمني', kind: 'EXPENSE', amount: '50000', currency: 'YER' },
  { text: 'فاتورة الكهرباء 15000', dialect: 'يمني', kind: 'EXPENSE', amount: '15000' },
  { text: 'رحت للسوق وصرفت 2000', dialect: 'يمني', kind: 'EXPENSE', amount: '2000' },
  { text: 'شريت قهوة 300', dialect: 'يمني', kind: 'EXPENSE', amount: '300' },
  { text: 'بضاعة من السوق 12000 ريال', dialect: 'يمني', kind: 'EXPENSE', amount: '12000', currency: 'YER' },
  { text: 'صرفت على الدواء 800', dialect: 'يمني', kind: 'EXPENSE', amount: '800' },
  { text: 'شريت بنزين 5 آلاف', dialect: 'يمني', kind: 'EXPENSE', amount: '5000' },
  { text: 'دفعت فاتورة المياه 2500 ريال', dialect: 'يمني', kind: 'EXPENSE', amount: '2500', currency: 'YER' },
  { text: 'صرفت مقاضي البيت 7000', dialect: 'يمني', kind: 'EXPENSE', amount: '7000' },
  {
    text: 'اشتريت بضاعة 30 ألف ريال يمني',
    dialect: 'يمني',
    kind: 'EXPENSE',
    amount: '30000',
    currency: 'YER',
  },
  { text: 'دفعت تاكسي 200', dialect: 'يمني', kind: 'EXPENSE', amount: '200' },
  {
    text: 'صرفت 15,000 ريال على البضاعة',
    dialect: 'يمني',
    kind: 'EXPENSE',
    amount: '15000',
    currency: 'YER',
  },
  { text: 'شريت إنترنت 3000', dialect: 'يمني', kind: 'EXPENSE', amount: '3000' },
  { text: 'دفعت يومية العامل 4000 ريال', dialect: 'يمني', kind: 'EXPENSE', amount: '4000', currency: 'YER' },

  // دخل
  {
    text: 'قبضت من أحمد 15000 ريال يمني مبيعات',
    dialect: 'يمني',
    kind: 'INCOME',
    amount: '15000',
    currency: 'YER',
    party: 'أحمد',
  },
  { text: 'بعت بضاعة 4000', dialect: 'يمني', kind: 'INCOME', amount: '4000' },
  { text: 'حصلت 2500 من العميل سالم', dialect: 'يمني', kind: 'INCOME', amount: '2500', party: 'سالم' },
  { text: 'استلمت مبيعات اليوم 8000', dialect: 'يمني', kind: 'INCOME', amount: '8000' },
  { text: 'إيراد المحل 20000', dialect: 'يمني', kind: 'INCOME', amount: '20000' },
  { text: 'أرباح اليوم 5000', dialect: 'يمني', kind: 'INCOME', amount: '5000' },
  { text: 'بعت 3 آلاف ريال', dialect: 'يمني', kind: 'INCOME', amount: '3000', currency: 'YER' },
  { text: 'قبضت 50 ألف ريال يمني', dialect: 'يمني', kind: 'INCOME', amount: '50000', currency: 'YER' },
  { text: 'ورد اليوم 9000 ريال', dialect: 'يمني', kind: 'INCOME', amount: '9000', currency: 'YER' },
  { text: 'بعت مبيعات 25,000 ريال', dialect: 'يمني', kind: 'INCOME', amount: '25000', currency: 'YER' },
  { text: 'تحصيل 800 من سالم', dialect: 'يمني', kind: 'INCOME', amount: '800', party: 'سالم' },

  // دين لي
  {
    text: 'دين على أحمد ألفين ريال يمني',
    dialect: 'يمني',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '2000',
    currency: 'YER',
    party: 'أحمد',
  },
  { text: 'سلفة لسالم 1000', dialect: 'يمني', kind: 'DEBT', side: 'RECEIVABLE', amount: '1000' },
  {
    text: 'باقي له 5000 ريال',
    dialect: 'يمني',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '5000',
    currency: 'YER',
  },
  { text: 'لي عنده 3000', dialect: 'يمني', kind: 'DEBT', side: 'RECEIVABLE', amount: '3000' },
  { text: 'له عند 500', dialect: 'يمني', kind: 'DEBT', side: 'RECEIVABLE', amount: '500' },
  {
    text: 'سلفت أحمد 2000 ريال',
    dialect: 'يمني',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '2000',
    currency: 'YER',
  },
  { text: 'أديت له دين 5000', dialect: 'يمني', kind: 'DEBT', side: 'RECEIVABLE', amount: '5000' },
  {
    text: 'عطيت له سلفة 3000 ريال',
    dialect: 'يمني',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '3000',
    currency: 'YER',
  },
  { text: 'باقي عنده 800', dialect: 'يمني', kind: 'DEBT', side: 'RECEIVABLE', amount: '800' },
  {
    text: 'دين على صالح 12,500 ريال يمني',
    dialect: 'يمني',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '12500',
    currency: 'YER',
    party: 'صالح',
  },

  // دين عليّ
  { text: 'دين عليه 500', dialect: 'يمني', kind: 'DEBT', side: 'PAYABLE', amount: '500' },
  { text: 'دين عليّ 1200', dialect: 'يمني', kind: 'DEBT', side: 'PAYABLE', amount: '1200' },
  { text: 'باقي علي 700', dialect: 'يمني', kind: 'DEBT', side: 'PAYABLE', amount: '700' },
  { text: 'عليه 900 ريال', dialect: 'يمني', kind: 'DEBT', side: 'PAYABLE', amount: '900', currency: 'YER' },
  { text: 'للمورد 5000 باقي عليه', dialect: 'يمني', kind: 'DEBT', side: 'PAYABLE', amount: '5000' },
  {
    text: 'علي دين 1500 ريال',
    dialect: 'يمني',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '1500',
    currency: 'YER',
  },
  { text: 'باقي عليه للمورد 2000', dialect: 'يمني', kind: 'DEBT', side: 'PAYABLE', amount: '2000' },

  // دفعة
  {
    text: 'سددت للمورد 500 ريال يمني',
    dialect: 'يمني',
    kind: 'PAYMENT',
    side: 'PAYABLE',
    amount: '500',
    currency: 'YER',
  },
  {
    text: 'دفعة من أحمد 500',
    dialect: 'يمني',
    kind: 'PAYMENT',
    side: 'RECEIVABLE',
    amount: '500',
    party: 'أحمد',
  },
  {
    text: 'دفعنا للعميل سالم 500',
    dialect: 'يمني',
    kind: 'PAYMENT',
    side: 'RECEIVABLE',
    amount: '500',
    party: 'سالم',
  },
  { text: 'سددت دين 2000', dialect: 'يمني', kind: 'PAYMENT', amount: '2000' },
  { text: 'تسديد 3000 ريال', dialect: 'يمني', kind: 'PAYMENT', amount: '3000', currency: 'YER' },
  { text: 'دفعت دفعة من أحمد 500', dialect: 'يمني', kind: 'PAYMENT', amount: '500' },
  { text: 'سددت لأحمد 1500', dialect: 'يمني', kind: 'PAYMENT', amount: '1500' },
  { text: 'عطيت سداد 700', dialect: 'يمني', kind: 'PAYMENT', amount: '700' },

  // أعطى: الباب اللي لازم يفضل مفتوح
  { text: 'أديت له 5000 ريال يمني', dialect: 'يمني', kind: null, amount: '5000', currency: 'YER' },
  { text: 'عطيت 500', dialect: 'يمني', kind: null, amount: '500' },
  { text: 'سلمته 500', dialect: 'يمني', kind: null, amount: '500' },
  { text: 'جاب 500', dialect: 'يمني', kind: null, amount: '500' },
  { text: 'دفعته 500', dialect: 'يمني', kind: null, amount: '500' },

  // مش حركة أصلًا
  { text: 'السلام عليكم', dialect: 'يمني', kind: null },
  { text: 'كيف حالك', dialect: 'يمني', kind: null },
  { text: 'كم باقي عند أحمد', dialect: 'يمني', kind: null },
  { text: 'بكرة أجي', dialect: 'يمني', kind: null },
  { text: 'تمام', dialect: 'يمني', kind: null },
  { text: 'يعني خلاص', dialect: 'يمني', kind: null },
  { text: 'والله ما أدري', dialect: 'يمني', kind: null },
  { text: 'كم صرفت الشهر', dialect: 'يمني', kind: null },

  // المبالغ
  { text: 'دفعت إيجار خمسين ألف', dialect: 'يمني', kind: 'EXPENSE', amount: '50000' },
  { text: 'دفعت إيجار مئتين ألف', dialect: 'يمني', kind: 'EXPENSE', amount: '200000' },
  { text: 'دفعت إيجار نص ألف', dialect: 'يمني', kind: 'EXPENSE', amount: '500' },
  { text: 'دفعت إيجار ألفين', dialect: 'يمني', kind: 'EXPENSE', amount: '2000' },
  { text: 'دفعت إيجار خمسة آلاف', dialect: 'يمني', kind: 'EXPENSE', amount: '5000' },
  { text: 'دفعت إيجار ٥٠٠', dialect: 'يمني', kind: 'EXPENSE', amount: '500' },
];

const EGYPTIAN: readonly CorpusCase[] = [
  // مصروف
  { text: 'دفعت 500 جنيه بنزين', dialect: 'مصري', kind: 'EXPENSE', amount: '500', currency: 'EGP' },
  { text: 'صرفت 300 جنيه مصري قهوة', dialect: 'مصري', kind: 'EXPENSE', amount: '300', currency: 'EGP' },
  { text: 'اشتريت مقاضي 1500 جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '1500', currency: 'EGP' },
  { text: 'خدت بضاعة بـ 8000 جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '8000', currency: 'EGP' },
  { text: 'دفعت فاتورة الكهرباء 600 جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '600', currency: 'EGP' },
  { text: 'دفعت إيجار المحل 4000 جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '4000', currency: 'EGP' },
  {
    text: 'صرفت على البضاعة 20 ألف جنيه',
    dialect: 'مصري',
    kind: 'EXPENSE',
    amount: '20000',
    currency: 'EGP',
  },
  { text: 'اشتريت بنزين 700 جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '700', currency: 'EGP' },
  { text: 'دفعت يومية الصبي 300 جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '300', currency: 'EGP' },
  { text: 'خدت مقاضي البيت 900 جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '900', currency: 'EGP' },
  {
    text: 'صرفت 12,000 جنيه على البضاعة',
    dialect: 'مصري',
    kind: 'EXPENSE',
    amount: '12000',
    currency: 'EGP',
  },
  {
    text: 'دفعت للمورد 5000 جنيه',
    dialect: 'مصري',
    kind: 'PAYMENT',
    side: 'PAYABLE',
    amount: '5000',
    currency: 'EGP',
  },

  // دخل
  {
    text: 'قبضت من أحمد 2000 جنيه مبيعات',
    dialect: 'مصري',
    kind: 'INCOME',
    amount: '2000',
    currency: 'EGP',
    party: 'أحمد',
  },
  { text: 'استلمت مبيعات اليوم 3000 جنيه', dialect: 'مصري', kind: 'INCOME', amount: '3000', currency: 'EGP' },
  {
    text: 'حصّلت 1500 جنيه من العميل سامي',
    dialect: 'مصري',
    kind: 'INCOME',
    amount: '1500',
    currency: 'EGP',
    party: 'سامي',
  },
  { text: 'بعت بضاعة 5000 جنيه', dialect: 'مصري', kind: 'INCOME', amount: '5000', currency: 'EGP' },
  { text: 'المرتب 7000 جنيه', dialect: 'مصري', kind: 'INCOME', amount: '7000', currency: 'EGP' },
  { text: 'إيراد اليوم 2500 جنيه', dialect: 'مصري', kind: 'INCOME', amount: '2500', currency: 'EGP' },
  { text: 'قبضت 30 ألف جنيه', dialect: 'مصري', kind: 'INCOME', amount: '30000', currency: 'EGP' },
  { text: 'عطاني 800 جنيه', dialect: 'مصري', kind: 'INCOME', amount: '800', currency: 'EGP' },

  // دين لي
  {
    text: 'دين على سامي 3000 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '3000',
    currency: 'EGP',
    party: 'سامي',
  },
  {
    // His ruling, 31 December: «ليه عنده ٢٠٠٠ معناها له عندي ٢٠٠٠» — the party has the money, so it is owed by the merchant.
    text: 'ليه عندي 2000 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '2000',
    currency: 'EGP',
  },
  {
    text: 'سلفته 1000 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '1000',
    currency: 'EGP',
  },
  {
    text: 'سلفت سامي 1500 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '1500',
    currency: 'EGP',
  },
  {
    text: 'باقي لي عنده 700 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '700',
    currency: 'EGP',
  },
  {
    text: 'فاضل له 500 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '500',
    currency: 'EGP',
  },
  {
    text: 'أديت له دين 4000 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '4000',
    currency: 'EGP',
  },

  // دين عليّ
  { text: 'عليه 900 جنيه', dialect: 'مصري', kind: 'DEBT', side: 'PAYABLE', amount: '900', currency: 'EGP' },
  {
    text: 'دين عليا 1200 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '1200',
    currency: 'EGP',
  },
  {
    text: 'باقي علي 600 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '600',
    currency: 'EGP',
  },
  {
    text: 'عليه للمورد 5000 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '5000',
    currency: 'EGP',
  },

  // دفعة
  {
    text: 'سددت للمورد 1000 جنيه',
    dialect: 'مصري',
    kind: 'PAYMENT',
    side: 'PAYABLE',
    amount: '1000',
    currency: 'EGP',
  },
  { text: 'دفعت دفعة من أحمد 500 جنيه', dialect: 'مصري', kind: 'PAYMENT', amount: '500', currency: 'EGP' },
  {
    text: 'دفعة من العميل سامي 800 جنيه',
    dialect: 'مصري',
    kind: 'PAYMENT',
    amount: '800',
    currency: 'EGP',
    party: 'سامي',
  },
  { text: 'تسديد 2000 جنيه', dialect: 'مصري', kind: 'PAYMENT', amount: '2000', currency: 'EGP' },
  { text: 'سلّمت له سداد 700 جنيه', dialect: 'مصري', kind: 'PAYMENT', amount: '700', currency: 'EGP' },

  // الباب المفتوح
  { text: 'أديت له 5000 جنيه', dialect: 'مصري', kind: null, amount: '5000', currency: 'EGP' },
  { text: 'عطيت 500 جنيه', dialect: 'مصري', kind: null, amount: '500', currency: 'EGP' },
  { text: 'سلّمت له 800 جنيه', dialect: 'مصري', kind: null, amount: '800', currency: 'EGP' },
  { text: 'جاب 500 جنيه', dialect: 'مصري', kind: null, amount: '500', currency: 'EGP' },

  // مش حركة
  { text: 'صباح الخير', dialect: 'مصري', kind: null },
  { text: 'إيه الأخبار', dialect: 'مصري', kind: null },
  { text: 'بكرة أعدي عليك', dialect: 'مصري', kind: null },
  { text: 'يعني كذا خلاص', dialect: 'مصري', kind: null },
  { text: 'كم صرفت الشهر ده', dialect: 'مصري', kind: null },

  // المبالغ
  { text: 'دفعت إيجار خمسين ألف جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '50000', currency: 'EGP' },
  { text: 'دفعت إيجار مية ألف جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '100000', currency: 'EGP' },
  { text: 'صرفت ألفين جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '2000', currency: 'EGP' },
  { text: 'صرفت ٧٠٠ جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '700', currency: 'EGP' },
  { text: 'اشتريت بضاعة 15,000 جنيه', dialect: 'مصري', kind: 'EXPENSE', amount: '15000', currency: 'EGP' },
];

const GULF: readonly CorpusCase[] = [
  // مصروف
  { text: 'صرفت 500 ريال سعودي بنزين', dialect: 'خليجي', kind: 'EXPENSE', amount: '500', currency: 'SAR' },
  { text: 'شريت بضاعة 3000 درهم', dialect: 'خليجي', kind: 'EXPENSE', amount: '3000', currency: 'AED' },
  { text: 'شريت مقاضي 400 درهم إماراتي', dialect: 'خليجي', kind: 'EXPENSE', amount: '400', currency: 'AED' },
  { text: 'دفعت إيجار 5000 ريال سعودي', dialect: 'خليجي', kind: 'EXPENSE', amount: '5000', currency: 'SAR' },
  {
    text: 'فاتورة الكهرباء 700 ريال قطري',
    dialect: 'خليجي',
    kind: 'EXPENSE',
    amount: '700',
    currency: 'QAR',
  },
  { text: 'صرفت 200 دينار كويتي قهوة', dialect: 'خليجي', kind: 'EXPENSE', amount: '200', currency: 'KWD' },
  { text: 'دفعت 100 دينار بحريني', dialect: 'خليجي', kind: 'EXPENSE', amount: '100', currency: 'BHD' },
  { text: 'صرفت 300 ريال عماني', dialect: 'خليجي', kind: 'EXPENSE', amount: '300', currency: 'OMR' },
  { text: 'شريت بنزين 150 ريال سعودي', dialect: 'خليجي', kind: 'EXPENSE', amount: '150', currency: 'SAR' },
  {
    text: 'صرفت على البضاعة 25 ألف ريال سعودي',
    dialect: 'خليجي',
    kind: 'EXPENSE',
    amount: '25000',
    currency: 'SAR',
  },
  { text: 'دفعت فاتورة الجوال 250 درهم', dialect: 'خليجي', kind: 'EXPENSE', amount: '250', currency: 'AED' },
  {
    text: 'شريت مقاضي البيت 1200 ريال سعودي',
    dialect: 'خليجي',
    kind: 'EXPENSE',
    amount: '1200',
    currency: 'SAR',
  },

  // دخل
  {
    text: 'قبضت من أحمد 8000 ريال سعودي مبيعات',
    dialect: 'خليجي',
    kind: 'INCOME',
    amount: '8000',
    currency: 'SAR',
    party: 'أحمد',
  },
  {
    text: 'استلمت مبيعات اليوم 3000 درهم',
    dialect: 'خليجي',
    kind: 'INCOME',
    amount: '3000',
    currency: 'AED',
  },
  {
    text: 'حصّلت 2000 ريال سعودي من العميل سالم',
    dialect: 'خليجي',
    kind: 'INCOME',
    amount: '2000',
    currency: 'SAR',
    party: 'سالم',
  },
  { text: 'بعت بضاعة 6000 ريال سعودي', dialect: 'خليجي', kind: 'INCOME', amount: '6000', currency: 'SAR' },
  { text: 'الراتب 12000 ريال قطري', dialect: 'خليجي', kind: 'INCOME', amount: '12000', currency: 'QAR' },
  { text: 'عطوني 1500 درهم', dialect: 'خليجي', kind: 'INCOME', amount: '1500', currency: 'AED' },
  { text: 'دفعولي 4000 ريال سعودي', dialect: 'خليجي', kind: 'INCOME', amount: '4000', currency: 'SAR' },
  { text: 'مبيعات اليوم 9000 ريال سعودي', dialect: 'خليجي', kind: 'INCOME', amount: '9000', currency: 'SAR' },

  // دين لي
  {
    text: 'دين على سالم 5000 ريال سعودي',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '5000',
    currency: 'SAR',
    party: 'سالم',
  },
  {
    // His ruling, 31 December: «ليه عنده ٢٠٠٠ معناها له عندي ٢٠٠٠» — the party has the money, so the merchant owes it.
    text: 'له عندي 3000 درهم',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '3000',
    currency: 'AED',
  },
  {
    text: 'باقي له 2000 ريال سعودي',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '2000',
    currency: 'SAR',
  },
  {
    text: 'سلفت أحمد 1000 درهم',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '1000',
    currency: 'AED',
  },
  {
    text: 'سلفة 1500 ريال قطري',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '1500',
    currency: 'QAR',
  },
  {
    text: 'أديت له دين 4000 ريال سعودي',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '4000',
    currency: 'SAR',
  },
  {
    text: 'عطيت له سلفة 700 درهم',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '700',
    currency: 'AED',
  },

  // دين عليّ
  {
    text: 'عليه 900 ريال سعودي',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '900',
    currency: 'SAR',
  },
  {
    text: 'باقي علي 600 درهم',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '600',
    currency: 'AED',
  },
  {
    text: 'دين عليّ 1200 ريال قطري',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '1200',
    currency: 'QAR',
  },
  {
    text: 'للمورد 5000 ريال سعودي باقي عليه',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '5000',
    currency: 'SAR',
  },

  // دفعة
  {
    text: 'سددت للمورد 1000 ريال سعودي',
    dialect: 'خليجي',
    kind: 'PAYMENT',
    side: 'PAYABLE',
    amount: '1000',
    currency: 'SAR',
  },
  { text: 'دفعة من سالم 500 درهم', dialect: 'خليجي', kind: 'PAYMENT', amount: '500', currency: 'AED' },
  {
    text: 'دفعنا للعميل أحمد 700 ريال سعودي',
    dialect: 'خليجي',
    kind: 'PAYMENT',
    amount: '700',
    currency: 'SAR',
    party: 'أحمد',
  },
  { text: 'تسديد 2000 ريال قطري', dialect: 'خليجي', kind: 'PAYMENT', amount: '2000', currency: 'QAR' },
  { text: 'سددت دين 3000 درهم', dialect: 'خليجي', kind: 'PAYMENT', amount: '3000', currency: 'AED' },

  // الباب المفتوح
  { text: 'أديت له 5000 ريال سعودي', dialect: 'خليجي', kind: null, amount: '5000', currency: 'SAR' },
  { text: 'عطيت 500 درهم', dialect: 'خليجي', kind: null, amount: '500', currency: 'AED' },
  { text: 'سلمته 800 ريال سعودي', dialect: 'خليجي', kind: null, amount: '800', currency: 'SAR' },
  { text: 'جاب 500 درهم', dialect: 'خليجي', kind: null, amount: '500', currency: 'AED' },

  // مش حركة
  { text: 'السلام عليكم ورحمة الله', dialect: 'خليجي', kind: null },
  { text: 'شخبارك', dialect: 'خليجي', kind: null },
  { text: 'أشوفك بكرة', dialect: 'خليجي', kind: null },
  { text: 'يعني كذا تمام', dialect: 'خليجي', kind: null },
  { text: 'كم باقي عند سالم', dialect: 'خليجي', kind: null },

  // المبالغ
  { text: 'صرفت خمسين ألف ريال سعودي', dialect: 'خليجي', kind: 'EXPENSE', amount: '50000', currency: 'SAR' },
  { text: 'صرفت مئتين ألف درهم', dialect: 'خليجي', kind: 'EXPENSE', amount: '200000', currency: 'AED' },
  { text: 'شريت بضاعة ألفين ريال سعودي', dialect: 'خليجي', kind: 'EXPENSE', amount: '2000', currency: 'SAR' },
  { text: 'صرفت ٤٠٠ درهم', dialect: 'خليجي', kind: 'EXPENSE', amount: '400', currency: 'AED' },
  {
    text: 'شريت بضاعة 18,000 ريال سعودي',
    dialect: 'خليجي',
    kind: 'EXPENSE',
    amount: '18000',
    currency: 'SAR',
  },
];

/** الحشو والكلام اللي الميكروفون بيسمعه فعلًا، مش جمل مرتبة. */
const FILLER: readonly CorpusCase[] = [
  {
    text: 'والله صرفت 500 ريال يمني بنزين',
    dialect: 'يمني',
    kind: 'EXPENSE',
    amount: '500',
    currency: 'YER',
  },
  { text: 'يعني دفعت إيجار 40 ألف', dialect: 'يمني', kind: 'EXPENSE', amount: '40000' },
  { text: 'خلاص شريت مقاضي 2500', dialect: 'يمني', kind: 'EXPENSE', amount: '2500' },
  { text: 'عشان البيت صرفت 1200', dialect: 'يمني', kind: 'EXPENSE', amount: '1200' },
  { text: 'صرفت 300 على الشاي والقهوة', dialect: 'يمني', kind: 'EXPENSE', amount: '300' },
  { text: 'دفعت 500 عشان التاكسي', dialect: 'يمني', kind: 'EXPENSE', amount: '500' },
  { text: 'بضاعة حقة المحل 6000 ريال', dialect: 'يمني', kind: 'EXPENSE', amount: '6000', currency: 'YER' },
  { text: 'صرفت 500 بدون عملة', dialect: 'يمني', kind: 'EXPENSE', amount: '500' },
  { text: 'قبضت 2000', dialect: 'يمني', kind: 'INCOME', amount: '2000' },
  // His ruling, 31 December: «جاب لي ممكن تكون رد دين أو سدد أو مدخول». Person and figure resolve; the type does not.
  {
    text: 'جاب لي سالم 1000 ريال',
    dialect: 'يمني',
    kind: null,
    amount: '1000',
    currency: 'YER',
    party: 'سالم',
  },
  { text: 'عطاني المدير 2000 ريال', dialect: 'يمني', kind: 'INCOME', amount: '2000', currency: 'YER' },
  { text: 'اللي عند أحمد من دين 3000', dialect: 'يمني', kind: 'DEBT', side: 'RECEIVABLE', amount: '3000' },
  { text: 'دين 1000', dialect: 'يمني', kind: 'DEBT', amount: '1000' },
  // His ruling, 31 December: the side comes from the preposition on the person, not from the word order.
  { text: 'باقي له عندي 500', dialect: 'يمني', kind: 'DEBT', side: 'PAYABLE', amount: '500' },
  { text: 'سلفة', dialect: 'يمني', kind: 'DEBT', side: 'RECEIVABLE' },
  {
    text: 'سددت للمورد 3000 ريال يمني عشان البضاعة',
    dialect: 'يمني',
    kind: 'PAYMENT',
    side: 'PAYABLE',
    amount: '3000',
    currency: 'YER',
  },
  { text: 'دفعة 500', dialect: 'يمني', kind: null, amount: '500' },
  { text: 'فاتورة', dialect: 'يمني', kind: 'EXPENSE' },
  { text: 'بضاعة 500', dialect: 'يمني', kind: 'EXPENSE', amount: '500' },
  { text: 'كم له عندي', dialect: 'يمني', kind: null },
  { text: 'يعني دفعت 400 جنيه بنزين', dialect: 'مصري', kind: 'EXPENSE', amount: '400', currency: 'EGP' },
  { text: 'والله قبضت 3000 جنيه', dialect: 'مصري', kind: 'INCOME', amount: '3000', currency: 'EGP' },
  { text: 'عطاني صاحبي 500 جنيه', dialect: 'مصري', kind: 'INCOME', amount: '500', currency: 'EGP' },
  {
    text: 'عليه 700 جنيه للمورد',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '700',
    currency: 'EGP',
  },
  { text: 'خلاص سددت 1000 جنيه', dialect: 'مصري', kind: 'PAYMENT', amount: '1000', currency: 'EGP' },
  {
    text: 'باقي لي عنده 400 جنيه',
    dialect: 'مصري',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '400',
    currency: 'EGP',
  },
  { text: 'والله صرفت 300 ريال سعودي', dialect: 'خليجي', kind: 'EXPENSE', amount: '300', currency: 'SAR' },
  { text: 'شخبار السوق، صرفت 700 درهم', dialect: 'خليجي', kind: 'EXPENSE', amount: '700', currency: 'AED' },
  { text: 'عطاني سالم 1000 ريال سعودي', dialect: 'خليجي', kind: 'INCOME', amount: '1000', currency: 'SAR' },
  { text: 'دفعولي 2000 درهم', dialect: 'خليجي', kind: 'INCOME', amount: '2000', currency: 'AED' },
  {
    text: 'عليه 500 ريال قطري',
    dialect: 'خليجي',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '500',
    currency: 'QAR',
  },
  { text: 'كم باقي له', dialect: 'خليجي', kind: null },
];

/**
 * The same sentences the way they are actually spoken: with filler, with the verb first and the figure last, with
 * the figure first, with a day in the middle, and with the halves and the percentages a merchant says out loud.
 * Built from the lexicon's own verbs and the app's own currencies, so a case's meaning is known by construction
 * rather than guessed, and a failure points at the parser rather than at the sentence.
 */
interface Speakable {
  readonly dialect: CorpusDialect;
  readonly expenseVerbs: readonly string[];
  readonly incomeVerbs: readonly string[];
  readonly fillers: readonly string[];
  readonly things: readonly string[];
  readonly names: readonly string[];
  readonly currencies: readonly { readonly word: string; readonly code: string }[];
}

const YEMENI_SPEECH: Speakable = {
  dialect: 'يمني',
  expenseVerbs: ['صرفت', 'دفعت', 'شريت'],
  incomeVerbs: ['قبضت', 'حصلت', 'استلمت'],
  fillers: ['يعني', 'والله', 'خلاص', 'كذا', 'عاد', 'طيب', 'اللي', 'منشان', 'عشان'],
  things: ['بنزين', 'بضاعة', 'قهوة', 'دواء', 'إيجار', 'مقاضي', 'إنترنت'],
  names: ['أحمد', 'سالم', 'عبده', 'صالح', 'فؤاد'],
  currencies: [
    { word: 'ريال يمني', code: 'YER' },
    { word: 'ريال سعودي', code: 'SAR' },
    { word: 'دولار', code: 'USD' },
  ],
};

const EGYPTIAN_SPEECH: Speakable = {
  dialect: 'مصري',
  expenseVerbs: ['صرفت', 'دفعت', 'اشتريت'],
  incomeVerbs: ['قبضت', 'حصلت', 'استلمت'],
  fillers: ['يعني', 'خلاص', 'بقى', 'طيب', 'اللي', 'عشان', 'كذا'],
  things: ['بنزين', 'بضاعة', 'أكل', 'دوا', 'إيجار', 'مشتريات', 'نت'],
  names: ['سامي', 'محمود', 'حسن', 'كريم', 'طارق'],
  currencies: [
    { word: 'جنيه', code: 'EGP' },
    { word: 'دولار', code: 'USD' },
    { word: 'ريال سعودي', code: 'SAR' },
  ],
};

const GULF_SPEECH: Speakable = {
  dialect: 'خليجي',
  expenseVerbs: ['صرفت', 'دفعت', 'شريت'],
  incomeVerbs: ['قبضت', 'حصلت', 'استلمت'],
  fillers: ['يعني', 'عاد', 'طيب', 'اللي', 'عشان', 'كذا', 'حقة'],
  things: ['بنزين', 'بضاعة', 'قهوة', 'دوا', 'إيجار', 'مشتريات', 'نت'],
  names: ['سالم', 'مبارك', 'خالد', 'راشد', 'فهد'],
  currencies: [
    { word: 'ريال سعودي', code: 'SAR' },
    { word: 'درهم', code: 'AED' },
    { word: 'ريال قطري', code: 'QAR' },
  ],
};

const DIGITS: readonly string[] = [
  '150',
  '300',
  '450',
  '700',
  '1200',
  '2500',
  '3000',
  '4500',
  '8000',
  '15000',
];

const DAYS: readonly string[] = ['', ' اليوم', ' امبارح', ' أول الشهر', ' يوم الخميس'];

function spokenCases(speech: Speakable): readonly CorpusCase[] {
  const cases: CorpusCase[] = [];
  let n = 0;
  for (const verb of speech.expenseVerbs) {
    for (const amount of DIGITS) {
      const currency = speech.currencies[n % speech.currencies.length]!;
      const thing = speech.things[n % speech.things.length]!;
      const filler = speech.fillers[n % speech.fillers.length]!;
      const day = DAYS[n % DAYS.length]!;
      const shape = n % 4;
      const text =
        shape === 0
          ? `${verb} ${amount} ${currency.word} ${thing}${day}`
          : shape === 1
            ? `${filler} ${verb} ${amount} ${currency.word}${day}`
            : shape === 2
              ? `${verb} ${amount} ${currency.word}${day} ${filler}`
              : `${verb} ${thing} ${amount} ${currency.word}${day}`;
      cases.push({
        text,
        dialect: speech.dialect,
        kind: 'EXPENSE',
        amount,
        currency: currency.code,
      });
      n += 1;
    }
  }
  n = 0;
  for (const verb of speech.incomeVerbs) {
    for (const amount of DIGITS) {
      const currency = speech.currencies[n % speech.currencies.length]!;
      const name = speech.names[n % speech.names.length]!;
      const filler = speech.fillers[n % speech.fillers.length]!;
      const day = DAYS[n % DAYS.length]!;
      const shape = n % 3;
      const text =
        shape === 0
          ? `${verb} ${amount} ${currency.word} من ${name}${day}`
          : shape === 1
            ? `${filler} ${verb} ${amount} ${currency.word} من ${name}`
            : `${verb} من ${name} ${amount} ${currency.word}${day}`;
      cases.push({
        text,
        dialect: speech.dialect,
        kind: 'INCOME',
        amount,
        currency: currency.code,
        party: name,
      });
      n += 1;
    }
  }
  return cases;
}

/**
 * The cases that must decide nothing: a question, a greeting, half a sentence, someone else's money, and a name
 * with no figure. Each of these is one where a guess would put a wrong row in his book.
 */
const SPOKEN_NEGATIVES: readonly CorpusCase[] = [
  { text: 'كم صرفت امبارح', dialect: 'يمني', kind: null },
  { text: 'يعني كم باقي على أحمد', dialect: 'يمني', kind: null },
  { text: 'والله كم دخل الشهر', dialect: 'يمني', kind: null },
  { text: 'كيف الحال يا صاحبي', dialect: 'يمني', kind: null },
  { text: 'السلام عليكم ورحمة الله', dialect: 'يمني', kind: null },
  { text: 'صباح الخير', dialect: 'يمني', kind: null },
  { text: 'طيب خلاص', dialect: 'يمني', kind: null },
  { text: 'أحمد', dialect: 'يمني', kind: null },
  { text: 'سالم بن علي', dialect: 'يمني', kind: null },
  { text: 'أحمد عنده بضاعة', dialect: 'يمني', kind: null },
  { text: 'فلوس أحمد عنده', dialect: 'يمني', kind: null },
  { text: 'صرفت', dialect: 'يمني', kind: null },
  { text: 'دفعت للبائع', dialect: 'يمني', kind: null },
  { text: 'كم صرفت امبارح', dialect: 'مصري', kind: null },
  { text: 'يعني كم باقي على سامي', dialect: 'مصري', kind: null },
  { text: 'بقى كم دخل الشهر', dialect: 'مصري', kind: null },
  { text: 'إزيك يا باشا', dialect: 'مصري', kind: null },
  { text: 'صباح الفل', dialect: 'مصري', kind: null },
  { text: 'خلاص كده', dialect: 'مصري', kind: null },
  { text: 'محمود', dialect: 'مصري', kind: null },
  { text: 'سامي معاه بضاعة', dialect: 'مصري', kind: null },
  { text: 'صرفت', dialect: 'مصري', kind: null },
  { text: 'كم صرفت امبارح', dialect: 'خليجي', kind: null },
  { text: 'عاد كم باقي على خالد', dialect: 'خليجي', kind: null },
  { text: 'شحالك يا الغالي', dialect: 'خليجي', kind: null },
  { text: 'يعطيك العافية', dialect: 'خليجي', kind: null },
  { text: 'طيب عاد', dialect: 'خليجي', kind: null },
  { text: 'مبارك', dialect: 'خليجي', kind: null },
  { text: 'خالد عنده فلوس', dialect: 'خليجي', kind: null },
  { text: 'دفعت', dialect: 'خليجي', kind: null },
  // A half payment and a percentage: the sentence decides a kind, but the figure it states is not the amount owed.
  { text: 'دفعت نص المبلغ لأحمد', dialect: 'يمني', kind: null },
  { text: 'دفعت 50% من الفاتورة', dialect: 'مصري', kind: null },
  { text: 'سددت جزء من الدين', dialect: 'خليجي', kind: null },
];

const SPOKEN: readonly CorpusCase[] = [
  ...spokenCases(YEMENI_SPEECH),
  ...spokenCases(EGYPTIAN_SPEECH),
  ...spokenCases(GULF_SPEECH),
  ...SPOKEN_NEGATIVES,
];

export const VOICE_CORPUS: readonly CorpusCase[] = [...YEMENI, ...EGYPTIAN, ...GULF, ...FILLER, ...SPOKEN];
