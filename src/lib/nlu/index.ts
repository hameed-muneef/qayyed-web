/**
 * Runtime loader for Qayyed's compact offline Arabic/English/Arabizi ML intent classifiers.
 *
 * Total footprint across 3 quantized models (Ask, Voice, Category): ~492 KB raw (~100 KB gzipped),
 * zero external dependencies, < 1 ms per query, 100% offline inside both the web app and standalone Android APK.
 *
 * Retrain anytime via: `npx tsx scripts/train-arabic-nlu.ts`
 */

import askModelJson from './askIntentModel.json';
import categoryModelJson from './categoryIntentModel.json';
import voiceModelJson from './voiceIntentModel.json';
import {
  compileClassifier,
  type ClassificationPrediction,
  type CompiledClassifier,
  type QuantizedModel,
} from './linearClassifier';
export {
  BUSINESS_PARTY_PREFIXES,
  EXTENDED_PARTY_HONORIFICS,
  extractExtendedPartyName,
  extractItemQueryFromAsk,
  extractUnknownItemLabel,
  matchesItemInBookText,
} from './openEntities';

export type AskNluLabel =
  | 'CASHBOX'
  | 'SPENT'
  | 'INCOME'
  | 'NET'
  | 'TOP_CATEGORY'
  | 'COMPARE'
  | 'PARTY_BALANCE'
  | 'DEBTS_OVERDUE'
  | 'DEBTS_AGING'
  | 'BUDGET_STATUS'
  | 'LAST_MOVEMENT'
  | 'CLOSURE_DIFF'
  | 'ALL_DEBTS'
  | 'PAYABLES'
  | 'DAILY_AVERAGE'
  | 'OUT_OF_DOMAIN';

export type VoiceNluLabel =
  'EXPENSE' | 'INCOME' | 'DEBT_RECEIVABLE' | 'DEBT_PAYABLE' | 'PAYMENT_RECEIVABLE' | 'PAYMENT_PAYABLE';

export type CategoryNluLabel =
  | 'طعام وشراب'
  | 'مواصلات ووقود'
  | 'إيجار وسكن'
  | 'فواتير وخدمات'
  | 'اتصالات وإنترنت'
  | 'بضاعة ومخزون'
  | 'صيانة وتجهيزات'
  | 'رواتب وعمالة'
  | 'تسويق وتغليف'
  | 'شحن وتوصيل'
  | 'صحة وعلاج'
  | 'تعليم واشتراكات'
  | 'مبيعات'
  | 'أخرى';

export interface VoiceNluPrediction extends ClassificationPrediction<VoiceNluLabel> {
  readonly kind: 'EXPENSE' | 'INCOME' | 'DEBT' | 'PAYMENT';
  readonly debtSide: 'RECEIVABLE' | 'PAYABLE' | null;
}

let askClassifier: CompiledClassifier<AskNluLabel> | null = null;
let voiceClassifier: CompiledClassifier<VoiceNluLabel> | null = null;
let categoryClassifier: CompiledClassifier<CategoryNluLabel> | null = null;

function getAskClassifier(): CompiledClassifier<AskNluLabel> {
  if (askClassifier === null) {
    askClassifier = compileClassifier(askModelJson as unknown as QuantizedModel<AskNluLabel>);
  }
  return askClassifier;
}

function getVoiceClassifier(): CompiledClassifier<VoiceNluLabel> {
  if (voiceClassifier === null) {
    voiceClassifier = compileClassifier(voiceModelJson as unknown as QuantizedModel<VoiceNluLabel>);
  }
  return voiceClassifier;
}

function getCategoryClassifier(): CompiledClassifier<CategoryNluLabel> {
  if (categoryClassifier === null) {
    categoryClassifier = compileClassifier(categoryModelJson as unknown as QuantizedModel<CategoryNluLabel>);
  }
  return categoryClassifier;
}

/** Predicts the most likely Qayyed financial question intent with calibrated confidence & margin. */
export function classifyAskIntent(question: string): ClassificationPrediction<AskNluLabel> | null {
  return getAskClassifier().predict(question);
}

/** Predicts the most likely semantic spending/income category for unseen Arabic/English item phrases. */
export function classifyExpenseCategory(text: string): ClassificationPrediction<CategoryNluLabel> | null {
  return getCategoryClassifier().predict(text);
}

/** Predicts the spoken/typed transaction kind and debt direction with calibrated confidence & margin. */
export function classifyVoiceIntent(text: string): VoiceNluPrediction | null {
  const pred = getVoiceClassifier().predict(text);
  if (pred === null) return null;

  switch (pred.label) {
    case 'EXPENSE':
      return { ...pred, kind: 'EXPENSE', debtSide: null };
    case 'INCOME':
      return { ...pred, kind: 'INCOME', debtSide: null };
    case 'DEBT_RECEIVABLE':
      return { ...pred, kind: 'DEBT', debtSide: 'RECEIVABLE' };
    case 'DEBT_PAYABLE':
      return { ...pred, kind: 'DEBT', debtSide: 'PAYABLE' };
    case 'PAYMENT_RECEIVABLE':
      return { ...pred, kind: 'PAYMENT', debtSide: 'RECEIVABLE' };
    case 'PAYMENT_PAYABLE':
      return { ...pred, kind: 'PAYMENT', debtSide: 'PAYABLE' };
  }
}
