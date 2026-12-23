/**
 * Qayyed's launcher and web icons, copied out of one checked-in set.
 *
 * The icon is not drawn here. It is the icon the original Kotlin Qayyed app ships, taken from that
 * repository (hameed-muneef/Qayyed, app/src/main/res at ed70a27b) and kept, byte for byte, in
 * brand/kotlin-icon/. The user rejected the earlier mark (the letter «ق» on a flat teal field) and asked
 * for the Kotlin app's icon, so the artwork, the navy gradient background, the adaptive foreground's
 * safe-zone framing, the monochrome layer and every density's PNG are the Kotlin app's own files.
 *
 *   brand/kotlin-icon/res/   the Android resources, exactly as the Kotlin app has them
 *   brand/kotlin-icon/web/   the same artwork as the browser icons, derived from the 512 master
 *
 * This script only distributes them:
 *
 *   node scripts/build-icons.mjs           write every icon into android/ and public/
 *   node scripts/build-icons.mjs --check   exit 1 if the tree has drifted from brand/kotlin-icon
 *
 * brand/kotlin-icon/README.md records where each file came from and how the web sizes were derived.
 */
/* global process, console */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'brand/kotlin-icon');
const CHECK = process.argv.includes('--check');

/** Every file under `dir`, as paths relative to it. */
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path).map((inner) => join(entry.name, inner)));
    else out.push(entry.name);
  }
  return out;
}

/** source folder -> destination folder */
const TREES = [
  [join(SOURCE, 'res'), join(ROOT, 'android/app/src/main/res')],
  [join(SOURCE, 'web'), join(ROOT, 'public')],
];

/**
 * Files that used to be generated here. If any is still on disk it shadows or duplicates the Kotlin
 * icon, so the build refuses rather than shipping two answers to the same question.
 */
const MUST_NOT_EXIST = [
  'android/app/src/main/res/values/ic_launcher_background.xml',
  'android/app/src/main/res/drawable/ic_launcher_foreground.xml',
  'android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml',
];

const files = [];
for (const [from, to] of TREES) {
  for (const relativePath of walk(from))
    files.push([join(from, relativePath), join(to, relativePath), relativePath]);
}

const problems = [];
if (CHECK) {
  for (const [source, target, name] of files) {
    if (!existsSync(target)) problems.push(`${name}: missing`);
    else if (!readFileSync(target).equals(readFileSync(source))) problems.push(`${name}: out of date`);
  }
  for (const path of MUST_NOT_EXIST)
    if (existsSync(join(ROOT, path))) problems.push(`${path}: stale file shadows the icon`);
  if (problems.length > 0) {
    console.error('Icons do not match brand/kotlin-icon. Run: node scripts/build-icons.mjs');
    for (const line of problems) console.error(`  ${line}`);
    process.exit(1);
  }
  console.log(`icons match brand/kotlin-icon (${files.length} files)`);
} else {
  for (const [source, target] of files) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(source));
  }
  console.log(`wrote ${files.length} files from brand/kotlin-icon`);
  for (const path of MUST_NOT_EXIST) {
    if (existsSync(join(ROOT, path))) console.log(`  stale file still in the tree (delete it): ${path}`);
  }
}
