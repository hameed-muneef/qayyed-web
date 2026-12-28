/** Runs the corpus once, so the gate and the readable table cannot disagree about what the app does. */
import { MOVEMENTS, QUERIES, classifyMovement, classifyQuery, tally } from './lines';

export interface CorpusResults {
  readonly movements: ReturnType<typeof tally>;
  readonly queries: ReturnType<typeof tally>;
  /** One line per fatal reading: what was said, and what the app made of it. */
  readonly wrong: readonly string[];
}

export function readCorpusResults(): CorpusResults {
  const movementResults = MOVEMENTS.map((line) => ({ line, ...classifyMovement(line) }));
  const queryResults = QUERIES.map((line) => ({ line, ...classifyQuery(line) }));
  const wrong = [
    ...movementResults
      .filter((result) => result.bucket === 'wrong')
      .map((result) => 'movement: ' + result.line.text + ' -> ' + JSON.stringify(result.got)),
    ...queryResults
      .filter((result) => result.bucket === 'wrong')
      .map((result) => 'question: ' + result.line.text + ' -> ' + JSON.stringify(result.got)),
  ];
  return {
    movements: tally(movementResults.map((result) => result.bucket)),
    queries: tally(queryResults.map((result) => result.bucket)),
    wrong,
  };
}
