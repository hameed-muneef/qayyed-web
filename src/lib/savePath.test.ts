/**
 * One save path, and only one.
 *
 * A download anchor inside the Android WebView is accepted and writes nothing, so a screen built on one tells the
 * merchant the file was saved and leaves him with nothing to open. That defect has been found four times now, each
 * time in a fresh copy of the same anchor. This test is the fifth one's warning: outside the shared saver, no source
 * file may create an object URL or set a download on an anchor.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(process.cwd(), 'src');
const ALLOWED = new Set([join(ROOT, 'lib', 'download.ts')]);

function sources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      found.push(...sources(path));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry)) continue;
    found.push(path);
  }
  return found;
}

describe('the save path', () => {
  it('lives in one file, and no screen carries its own copy', () => {
    const offenders: string[] = [];
    for (const path of sources(ROOT)) {
      if (ALLOWED.has(path)) continue;
      const text = readFileSync(path, 'utf8');
      if (text.includes('createObjectURL') || /\.download\s*=/.test(text)) {
        offenders.push(path.slice(process.cwd().length + 1));
      }
    }
    expect(offenders).toEqual([]);
  });
});
