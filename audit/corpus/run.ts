/**
 * The scenario corpus, printed as a table and gated: a wrong reading exits non-zero.
 *
 * Run with: npx tsx audit/corpus/run.ts
 */
import { writeFileSync } from 'node:fs';
import { MOVEMENTS, QUERIES, classifyMovement, classifyQuery, tally } from './lines';

const movementResults = MOVEMENTS.map((line) => ({ line, ...classifyMovement(line) }));
const queryResults = QUERIES.map((line) => ({ line, ...classifyQuery(line) }));

console.log('=== MOVEMENTS ===');
for (const result of movementResults) {
  const mark = result.bucket === 'correct' ? 'OK  ' : result.bucket === 'asked' ? 'ASK ' : 'WRONG';
  console.log(
    mark +
      ' | ' +
      result.line.text +
      ' | want ' +
      String(result.line.want) +
      (result.line.amount === undefined ? '' : ' ' + result.line.amount) +
      (result.line.party === undefined ? '' : ' ' + result.line.party) +
      (result.line.side === undefined ? '' : ' ' + result.line.side) +
      (result.line.currency === undefined ? '' : ' ' + result.line.currency) +
      ' | got ' +
      JSON.stringify(result.got),
  );
}

console.log('=== QUERIES ===');
for (const result of queryResults) {
  const mark = result.bucket === 'correct' ? 'OK  ' : result.bucket === 'asked' ? 'ASK ' : 'WRONG';
  console.log(
    mark +
      ' | ' +
      result.line.text +
      ' | want ' +
      (result.line.mustAsk === true ? 'a refusal' : (result.line.figure ?? 'a figure')) +
      ' | got ' +
      JSON.stringify(result.got),
  );
}

const md: string[] = [];
md.push('# Corpus results');
md.push('');
md.push('| bucket | sentence | must produce | produced |');
md.push('| --- | --- | --- | --- |');
for (const r of movementResults) {
  md.push(
    '| ' +
      r.bucket +
      ' | ' +
      r.line.text +
      ' | ' +
      String(r.line.want) +
      (r.line.amount === undefined ? '' : ' ' + r.line.amount) +
      (r.line.party === undefined ? '' : ' ' + r.line.party) +
      (r.line.side === undefined ? '' : ' ' + r.line.side) +
      (r.line.currency === undefined ? '' : ' ' + r.line.currency) +
      (r.line.why === undefined ? '' : ' (' + r.line.why + ')') +
      ' | ' +
      String(r.got.kind) +
      ' ' +
      String(r.got.amount) +
      ' ' +
      String(r.got.party) +
      ' ' +
      String(r.got.side) +
      ' ' +
      String(r.got.currency) +
      ' ' +
      JSON.stringify(r.got.ambiguity) +
      ' |',
  );
}
for (const r of queryResults) {
  md.push(
    '| ' +
      r.bucket +
      ' | ' +
      r.line.text +
      ' | ' +
      (r.line.mustAsk === true ? 'a refusal' : (r.line.figure ?? 'a figure')) +
      ' | ' +
      String(r.got.headline) +
      ' |',
  );
}
md.push('');
md.push('movements ' + JSON.stringify(tally(movementResults.map((r) => r.bucket))));
md.push('queries ' + JSON.stringify(tally(queryResults.map((r) => r.bucket))));
writeFileSync('/tmp/corpus-results.md', md.join('\n'));
writeFileSync('/tmp/corpus-results.json', JSON.stringify({ movementResults, queryResults }, null, 2));
const movementTally = tally(movementResults.map((r) => r.bucket));
const queryTally = tally(queryResults.map((r) => r.bucket));
console.log('=== TOTALS ===');
console.log('movements ' + JSON.stringify(movementTally));
console.log('queries   ' + JSON.stringify(queryTally));

// The gate: a wrong reading is the only fatal class. Asking is acceptable; a wrong intent, figure, party or side is not.
const wrongLines = [
  ...movementResults
    .filter((r) => r.bucket === 'wrong')
    .map((r) => 'movement: ' + r.line.text + ' -> ' + JSON.stringify(r.got)),
  ...queryResults
    .filter((r) => r.bucket === 'wrong')
    .map((r) => 'question: ' + r.line.text + ' -> ' + JSON.stringify(r.got)),
];
if (wrongLines.length > 0) {
  console.error('WRONG readings: ' + String(wrongLines.length));
  for (const line of wrongLines) console.error('  ' + line);
  process.exit(1);
}
