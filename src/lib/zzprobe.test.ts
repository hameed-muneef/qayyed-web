import { it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';
it('probe', () => {
  for (const p of ['عم علي دفع لي 500', 'سالم دفع لي 500', 'عم علي سدد لي 500', 'خال علي دفع لي 500']) {
    const r = parseArabicVoiceEntry(p);
    console.log('PROBE', p, '=>', JSON.stringify({ party: r.partyName }));
  }
});
