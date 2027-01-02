import { detectQueryDirection, normalizeForDirection, type QueryDirection } from './queryDirection';

interface VectorizerBlock {
  ngram_range: [number, number];
  vocab: Record<string, number>;
  idf: number[];
}

interface DirectionModelData {
  version: number;
  labels: QueryDirection[];
  char: VectorizerBlock;
  word: VectorizerBlock;
  coef: number[][];
  intercept: number[];
}

export interface DirectionPrediction {
  direction: QueryDirection;
  confidence: number;
  secondDirection: QueryDirection;
  secondConfidence: number;
  margin: number;
}

export interface TransactionDirectionResult {
  direction: QueryDirection | null;
  confidence: number;
  margin: number;
  candidates: [QueryDirection, QueryDirection];
  needsConfirmation: boolean;
  source: 'rule' | 'ml' | 'ambiguous';
}

let cachedModel: DirectionModelData | null = null;

export async function loadDirectionModel(): Promise<DirectionModelData> {
  if (cachedModel) return cachedModel;
  const res = await fetch('/models/direction_model.json');
  if (!res.ok) throw new Error(`Failed to load direction model: ${res.status}`);
  cachedModel = (await res.json()) as DirectionModelData;
  return cachedModel;
}

function extractCharWbNgrams(text: string, minN: number, maxN: number): Map<string, number> {
  const counts = new Map<string, number>();
  const words = text.split(' ').filter(Boolean);
  for (const word of words) {
    const padded = ` ${word} `;
    for (let n = minN; n <= maxN; n++) {
      if (padded.length < n) continue;
      for (let i = 0; i <= padded.length - n; i++) {
        const gram = padded.slice(i, i + n);
        counts.set(gram, (counts.get(gram) ?? 0) + 1);
      }
    }
  }
  return counts;
}

function extractWordNgrams(text: string, minN: number, maxN: number): Map<string, number> {
  const counts = new Map<string, number>();
  const tokens = text.split(' ').filter(Boolean);
  for (let n = minN; n <= maxN; n++) {
    if (tokens.length < n) continue;
    for (let i = 0; i <= tokens.length - n; i++) {
      const gram = tokens.slice(i, i + n).join(' ');
      counts.set(gram, (counts.get(gram) ?? 0) + 1);
    }
  }
  return counts;
}

function toNormalizedTfidf(
  counts: Map<string, number>,
  block: VectorizerBlock,
  offset: number
): Map<number, number> {
  const sparse = new Map<number, number>();
  let normSq = 0;
  for (const [gram, count] of counts.entries()) {
    const idx = block.vocab[gram];
    if (idx === undefined) continue;
    const idfVal = block.idf[idx];
    if (idfVal === undefined) continue;
    const val = (1 + Math.log(count)) * idfVal;
    sparse.set(idx, val);
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq) || 1;
  const shifted = new Map<number, number>();
  for (const [idx, val] of sparse.entries()) {
    shifted.set(offset + idx, val / norm);
  }
  return shifted;
}

function softmax(logits: number[]): number[] {
  const maxLogit = Math.max(...logits);
  const exps = logits.map((x) => Math.exp(x - maxLogit));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((x) => x / sum);
}

function runModel(model: DirectionModelData, rawText: string): DirectionPrediction {
  const clean = normalizeForDirection(rawText);

  const charCounts = extractCharWbNgrams(clean, model.char.ngram_range[0], model.char.ngram_range[1]);
  const wordCounts = extractWordNgrams(clean, model.word.ngram_range[0], model.word.ngram_range[1]);

  const charVec = toNormalizedTfidf(charCounts, model.char, 0);
  const wordOffset = model.char.idf.length;
  const wordVec = toNormalizedTfidf(wordCounts, model.word, wordOffset);

  const logits: number[] = model.labels.map((_, classIdx) => {
    let score = model.intercept[classIdx] ?? 0;
    const row = model.coef[classIdx] ?? [];
    for (const [idx, val] of charVec.entries()) score += (row[idx] ?? 0) * val;
    for (const [idx, val] of wordVec.entries()) score += (row[idx] ?? 0) * val;
    return score;
  });

  const probs = softmax(logits);
  const ranked = probs
    .map((confidence, i) => ({
      direction: model.labels[i] ?? ('NET' as QueryDirection),
      confidence,
    }))
    .sort((a, b) => b.confidence - a.confidence);

  const top1 = ranked[0] ?? { direction: 'NET' as QueryDirection, confidence: 0 };
  const top2 = ranked[1] ?? { direction: 'NET' as QueryDirection, confidence: 0 };

  return {
    direction: top1.direction,
    confidence: top1.confidence,
    secondDirection: top2.direction,
    secondConfidence: top2.confidence,
    margin: top1.confidence - top2.confidence,
  };
}

export async function predictDirection(rawText: string): Promise<DirectionPrediction> {
  const model = await loadDirectionModel();
  return runModel(model, rawText);
}

export function predictDirectionSync(rawText: string): DirectionPrediction | null {
  if (!cachedModel) return null;
  return runModel(cachedModel, rawText);
}

export async function resolveQueryDirection(question: string): Promise<QueryDirection> {
  const ruleDir = detectQueryDirection(question).direction;
  if (ruleDir !== 'NET') return ruleDir;

  try {
    const pred = await predictDirection(question);
    return pred.confidence >= 0.65 && pred.margin >= 0.25 ? pred.direction : 'NET';
  } catch {
    return 'NET';
  }
}

export function resolveQueryDirectionSync(question: string): QueryDirection {
  const ruleDir = detectQueryDirection(question).direction;
  if (ruleDir !== 'NET') return ruleDir;

  const pred = predictDirectionSync(question);
  if (!pred) return 'NET';
  return pred.confidence >= 0.65 && pred.margin >= 0.25 ? pred.direction : 'NET';
}

export async function resolveTransactionDirection(text: string): Promise<TransactionDirectionResult> {
  const ruleDir = detectQueryDirection(text).direction;
  if (ruleDir !== 'NET') {
    return {
      direction: ruleDir,
      confidence: 1,
      margin: 1,
      candidates: [ruleDir, 'NET'],
      needsConfirmation: false,
      source: 'rule',
    };
  }

  try {
    const pred = await predictDirection(text);
    const isConfident = pred.confidence >= 0.8 && pred.margin >= 0.35 && pred.direction !== 'NET';
    return {
      direction: isConfident ? pred.direction : null,
      confidence: pred.confidence,
      margin: pred.margin,
      candidates: [pred.direction, pred.secondDirection],
      needsConfirmation: !isConfident,
      source: isConfident ? 'ml' : 'ambiguous',
    };
  } catch {
    return {
      direction: null,
      confidence: 0,
      margin: 0,
      candidates: ['INFLOW', 'OUTFLOW'],
      needsConfirmation: true,
      source: 'ambiguous',
    };
  }
}
