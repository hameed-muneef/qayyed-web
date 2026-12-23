/**
 * Qayyed's app icons, from the one mark the app already draws.
 *
 * The mark is the letter the top bar shows (src/app/AppShell.tsx, `.qy-topbar__mark`), outlined from
 * Tajawal ExtraBold (the app's own font, weight 800) into `brand/mark.json`. This script turns that one
 * outline and the app's own colour tokens into every icon the app ships:
 *
 *   android/app/src/main/res/values/ic_launcher_background.xml   the brand background colour
 *   android/app/src/main/res/drawable/ic_launcher_foreground.xml the mark, inside the adaptive safe zone
 *   android/app/src/main/res/drawable/ic_launcher_monochrome.xml the same mark for Android 13 themed icons
 *   android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml   adaptive icon: background + foreground + monochrome
 *   android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml
 *   android/app/src/main/res/mipmap-<density>/ic_launcher.png    legacy square, every density
 *   android/app/src/main/res/mipmap-<density>/ic_launcher_round.png
 *   public/favicon.svg, public/favicon-32.png, public/apple-touch-icon.png
 *   public/icons/icon-192.png, icon-512.png, icon-maskable-512.png
 *   public/manifest.webmanifest                                  the web app manifest, pointing at them
 *
 * Nothing here is a new dependency: the PNGs are drawn by the small rasteriser below and written with
 * Node's own zlib.
 *
 *   node scripts/build-icons.mjs           rewrite every icon
 *   node scripts/build-icons.mjs --check    exit 1 if a committed icon no longer matches the mark
 *
 * Run `--check` after changing a colour token, the mark, or the app's name: it is the guard that keeps
 * the launcher icon and the top bar from drifting apart.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import process from 'node:process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const MARK = JSON.parse(readFileSync(join(ROOT, 'brand/mark.json'), 'utf8'));

/* ------------------------------------------------------------------------------------------------
 * The app's own sources: the letter the top bar draws, and the tokens the icon takes its colours from.
 * ---------------------------------------------------------------------------------------------- */

function read(relative) {
  return readFileSync(join(ROOT, relative), 'utf8');
}

/** The character inside the top bar's mark span: the app's own drawing of the brand mark. */
function headerGlyph() {
  const shell = read('src/app/AppShell.tsx');
  const match = /className="qy-topbar__mark"[^>]*>\s*([^\s<])\s*</.exec(shell);
  if (match === null) throw new Error('AppShell.tsx no longer draws a .qy-topbar__mark character');
  return match[1];
}

/** Colour tokens from the light theme, which is what a launcher icon is drawn for. */
function tokens() {
  const css = read('src/styles/tokens.css');
  const start = css.indexOf(':root');
  const block = css.slice(start, css.indexOf('}', css.indexOf('--qy-skeleton-sheen', start)));
  const map = new Map();
  for (const line of block.split('\n')) {
    const hit = /^\s*(--qy-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/.exec(line);
    if (hit !== null) map.set(hit[1], hit[2].toLowerCase());
  }
  return map;
}

/** The app's name and one-line description, in the app's own words. */
function appWords() {
  const ar = read('src/i18n/ar.ts');
  const pick = (key) => {
    const hit = new RegExp(`'${key}'\\s*:\\s*'([^']+)'`).exec(ar);
    if (hit === null) throw new Error(`src/i18n/ar.ts has no '${key}'`);
    return hit[1];
  };
  return { name: pick('app.name'), tagline: pick('app.tagline') };
}

const glyph = headerGlyph();
if (glyph !== MARK.glyph) {
  throw new Error(
    `the top bar draws "${glyph}" but brand/mark.json outlines "${MARK.glyph}": the icon would not be the app's mark`,
  );
}

const TOKENS = tokens();
const colour = (token) => {
  const value = TOKENS.get(token);
  if (value === undefined) throw new Error(`src/styles/tokens.css has no ${token}`);
  return value;
};

const BACKGROUND = colour(MARK.colours.background);
const FOREGROUND = colour(MARK.colours.foreground);
const THEME_COLOUR = colour(MARK.manifest.themeColour);
const BACKGROUND_COLOUR = colour(MARK.manifest.backgroundColour);
const WORDS = appWords();

const HEAVY = Number(/(--qy-fw-heavy\s*:\s*(\d+))/.exec(read('src/styles/tokens.css'))?.[2] ?? NaN);
if (HEAVY !== MARK.font.weight) {
  throw new Error(
    `the top bar's mark is drawn at weight ${HEAVY}, the outline was taken at ${MARK.font.weight}`,
  );
}

/* ------------------------------------------------------------------------------------------------
 * The mark, as a path the rasteriser can fill: ink centred on the origin, 1000 units tall, y down.
 * ---------------------------------------------------------------------------------------------- */

const PATH = MARK.design.path;
const INK_HEIGHT = MARK.design.inkHeight;

/* ------------------------------------------------------------------------------------------------
 * A tiny path flattener and scanline fill. Coverage is exact across a pixel and sampled four times
 * down it, which is plenty for a launcher icon.
 * ---------------------------------------------------------------------------------------------- */

const CURVE_TOLERANCE = 0.08; // device pixels

function flattenPath(d, scale, cx, cy) {
  const subpaths = [];
  let current = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let command = '';
  const numbers = d.match(/-?\d*\.?\d+(?:e-?\d+)?/g)?.map(Number) ?? [];
  let i = 0;
  const point = (px, py) => [cx + px * scale, cy + py * scale];
  const next = () => numbers[i++];
  const commands = d.match(/[MmLlQqCcZzHhVv]/g) ?? [];
  let ci = 0;
  const commit = () => {
    if (current.length > 0) {
      subpaths.push(current);
      current = [];
    }
  };

  while (ci < commands.length) {
    command = commands[ci++];
    switch (command) {
      case 'M':
      case 'm': {
        commit();
        const px = next();
        const py = next();
        if (command === 'm') {
          x += px;
          y += py;
        } else {
          x = px;
          y = py;
        }
        startX = x;
        startY = y;
        current = [point(x, y)];
        break;
      }
      case 'L':
      case 'l': {
        const px = next();
        const py = next();
        if (command === 'l') {
          x += px;
          y += py;
        } else {
          x = px;
          y = py;
        }
        current.push(point(x, y));
        break;
      }
      case 'H':
      case 'h': {
        const px = next();
        x = command === 'h' ? x + px : px;
        current.push(point(x, y));
        break;
      }
      case 'V':
      case 'v': {
        const py = next();
        y = command === 'v' ? y + py : py;
        current.push(point(x, y));
        break;
      }
      case 'Q':
      case 'q': {
        const c1x = next();
        const c1y = next();
        const px = next();
        const py = next();
        const from = point(x, y);
        const c1 = command === 'q' ? point(x + c1x, y + c1y) : point(c1x, c1y);
        const to = command === 'q' ? point(x + px, y + py) : point(px, py);
        flattenQuad(from, c1, to, current);
        x = command === 'q' ? x + px : px;
        y = command === 'q' ? y + py : py;
        break;
      }
      case 'C':
      case 'c': {
        const c1x = next();
        const c1y = next();
        const c2x = next();
        const c2y = next();
        const px = next();
        const py = next();
        const from = point(x, y);
        const c1 = command === 'c' ? point(x + c1x, y + c1y) : point(c1x, c1y);
        const c2 = command === 'c' ? point(x + c2x, y + c2y) : point(c2x, c2y);
        const to = command === 'c' ? point(x + px, y + py) : point(px, py);
        flattenCubic(from, c1, c2, to, current);
        x = command === 'c' ? x + px : px;
        y = command === 'c' ? y + py : py;
        break;
      }
      case 'Z':
      case 'z': {
        x = startX;
        y = startY;
        commit();
        break;
      }
      default:
        throw new Error(`unsupported path command ${command}`);
    }
  }
  commit();
  return subpaths;
}

function flattenQuad(p0, p1, p2, out) {
  const dx = p0[0] - 2 * p1[0] + p2[0];
  const dy = p0[1] - 2 * p1[1] + p2[1];
  if (Math.hypot(dx, dy) <= CURVE_TOLERANCE * 4) {
    out.push(p2);
    return;
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const a = mid(p0, p1);
  const b = mid(p1, p2);
  const m = mid(a, b);
  flattenQuad(p0, a, m, out);
  flattenQuad(m, b, p2, out);
}

function flattenCubic(p0, p1, p2, p3, out) {
  const d1 = Math.abs(p0[0] - 2 * p1[0] + p2[0]) + Math.abs(p0[1] - 2 * p1[1] + p2[1]);
  const d2 = Math.abs(p1[0] - 2 * p2[0] + p3[0]) + Math.abs(p1[1] - 2 * p2[1] + p3[1]);
  if (Math.max(d1, d2) <= CURVE_TOLERANCE * 4) {
    out.push(p3);
    return;
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const p01 = mid(p0, p1);
  const p12 = mid(p1, p2);
  const p23 = mid(p2, p3);
  const p012 = mid(p01, p12);
  const p123 = mid(p12, p23);
  const m = mid(p012, p123);
  flattenCubic(p0, p01, p012, m, out);
  flattenCubic(m, p123, p23, p3, out);
}

function circlePath(cx, cy, r) {
  const k = 0.5522847498 * r;
  return [
    ['M', cx + r, cy],
    ['C', cx + r, cy + k, cx + k, cy + r, cx, cy + r],
    ['C', cx - k, cy + r, cx - r, cy + k, cx - r, cy],
    ['C', cx - r, cy - k, cx - k, cy - r, cx, cy - r],
    ['C', cx + k, cy - r, cx + r, cy - k, cx + r, cy],
    ['Z'],
  ];
}

function roundedSquarePath(size, radius) {
  const k = 0.5522847498 * radius;
  const x0 = 0;
  const y0 = 0;
  const x1 = size;
  const y1 = size;
  return [
    ['M', x0 + radius, y0],
    ['L', x1 - radius, y0],
    ['C', x1 - radius + k, y0, x1, y0 + radius - k, x1, y0 + radius],
    ['L', x1, y1 - radius],
    ['C', x1, y1 - radius + k, x1 - radius + k, y1, x1 - radius, y1],
    ['L', x0 + radius, y1],
    ['C', x0 + radius - k, y1, x0, y1 - radius + k, x0, y1 - radius],
    ['L', x0, y0 + radius],
    ['C', x0, y0 + radius - k, x0 + radius - k, y0, x0 + radius, y0],
    ['Z'],
  ];
}

/** Flatten a list of [command, ...coords] into device-space polylines. */
function flattenCommands(commands) {
  const subpaths = [];
  let current = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  for (const [command, ...n] of commands) {
    if (command === 'M') {
      if (current.length > 0) subpaths.push(current);
      x = n[0];
      y = n[1];
      startX = x;
      startY = y;
      current = [[x, y]];
    } else if (command === 'L') {
      x = n[0];
      y = n[1];
      current.push([x, y]);
    } else if (command === 'C') {
      flattenCubic([x, y], [n[0], n[1]], [n[2], n[3]], [n[4], n[5]], current);
      x = n[4];
      y = n[5];
    } else if (command === 'Z') {
      x = startX;
      y = startY;
      if (current.length > 0) subpaths.push(current);
      current = [];
    }
  }
  if (current.length > 0) subpaths.push(current);
  return subpaths;
}

/** Coverage of a filled path, 0..1 per pixel, non-zero winding. */
function coverage(subpaths, width, height, subSamples = 4) {
  const cov = new Float32Array(width * height);
  const edges = [];
  for (const subpath of subpaths) {
    for (let i = 0; i < subpath.length; i++) {
      const a = subpath[i];
      const b = subpath[(i + 1) % subpath.length];
      if (a[1] === b[1]) continue;
      edges.push([a[0], a[1], b[0], b[1], b[1] > a[1] ? 1 : -1]);
    }
  }
  const weight = 1 / subSamples;
  const spans = [];
  for (let y = 0; y < height; y++) {
    for (let s = 0; s < subSamples; s++) {
      const sy = y + (s + 0.5) * weight;
      spans.length = 0;
      for (const [x0, y0, x1, y1, direction] of edges) {
        const lo = y0 < y1 ? y0 : y1;
        const hi = y0 < y1 ? y1 : y0;
        if (sy < lo || sy >= hi) continue;
        const t = (sy - y0) / (y1 - y0);
        spans.push([x0 + t * (x1 - x0), direction]);
      }
      if (spans.length < 2) continue;
      spans.sort((p, q) => p[0] - q[0]);
      let winding = 0;
      let from = 0;
      for (const [sx, direction] of spans) {
        const before = winding;
        winding += direction;
        if (before === 0 && winding !== 0) {
          from = sx;
        } else if (before !== 0 && winding === 0) {
          const a = Math.max(from, 0);
          const b = Math.min(sx, width);
          if (b <= a) continue;
          const first = Math.floor(a);
          const last = Math.floor(b - 1e-9);
          for (let px = first; px <= last; px++) {
            const overlap = Math.min(b, px + 1) - Math.max(a, px);
            if (overlap > 0) cov[y * width + px] += overlap * weight;
          }
        }
      }
    }
  }
  for (let i = 0; i < cov.length; i++) if (cov[i] > 1) cov[i] = 1;
  return cov;
}

/* ------------------------------------------------------------------------------------------------
 * PNG output
 * ---------------------------------------------------------------------------------------------- */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function hexToRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

/**
 * One icon: the background shape in the brand colour, the mark on top in the foreground colour.
 * `inkFraction` is the height of the letter's ink as a share of the image, so every icon in the app
 * shows the letter at the same size relative to what a launcher shows.
 */
function renderIcon(size, shape, inkFraction) {
  const background = hexToRgb(BACKGROUND);
  const foreground = hexToRgb(FOREGROUND);
  const radius = size * MARK.geometry.legacyCornerFraction;

  const shapePath =
    shape === 'circle'
      ? flattenCommands(circlePath(size / 2, size / 2, size / 2))
      : shape === 'rounded'
        ? flattenCommands(roundedSquarePath(size, radius))
        : flattenCommands(roundedSquarePath(size, 0));
  const backgroundCoverage = coverage(shapePath, size, size);

  const scale = (size * inkFraction) / INK_HEIGHT;
  const glyphPath = flattenPath(PATH, scale, size / 2, size / 2);
  const glyphCoverage = coverage(glyphPath, size, size);

  const rgba = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const a = backgroundCoverage[i];
    const g = glyphCoverage[i] * a;
    const alpha = g + a * (1 - g);
    if (alpha <= 0) continue;
    for (let c = 0; c < 3; c++) {
      const value = (foreground[c] * g + background[c] * a * (1 - g)) / alpha;
      rgba[i * 4 + c] = Math.max(0, Math.min(255, Math.round(value)));
    }
    rgba[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
  }
  return encodePng(size, size, rgba);
}

/* ------------------------------------------------------------------------------------------------
 * The files
 * ---------------------------------------------------------------------------------------------- */

const files = new Map();

const xml = (lines) => lines.join('\n') + '\n';

// The adaptive icon's canvas is 108dp; the letter's ink is 46dp tall, which leaves the whole letter
// inside the 66dp safe circle (its widest corner sits 28.7dp from the centre, the circle's radius is 33dp).
const ADAPTIVE_CANVAS = 108;
const ADAPTIVE_INK = MARK.geometry.adaptiveInkDp;
const VISIBLE_FRACTION = MARK.geometry.maskVisibleFraction; // launchers show the middle 72dp of 108dp
const PNG_INK = ADAPTIVE_INK / ADAPTIVE_CANVAS / VISIBLE_FRACTION;

const vectorScale = ADAPTIVE_INK / INK_HEIGHT;
const vector = (fill) =>
  xml([
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!-- Generated by scripts/build-icons.mjs from brand/mark.json. Do not edit by hand. -->',
    '<!-- The letter the top bar draws, outlined from Tajawal ExtraBold and kept inside the 66dp safe zone. -->',
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"',
    `    android:width="${ADAPTIVE_CANVAS}dp"`,
    `    android:height="${ADAPTIVE_CANVAS}dp"`,
    `    android:viewportWidth="${ADAPTIVE_CANVAS}"`,
    `    android:viewportHeight="${ADAPTIVE_CANVAS}">`,
    `    <group android:translateX="${ADAPTIVE_CANVAS / 2}" android:translateY="${ADAPTIVE_CANVAS / 2}"`,
    `        android:scaleX="${vectorScale.toFixed(6)}" android:scaleY="${vectorScale.toFixed(6)}">`,
    `        <path android:fillColor="${fill}" android:pathData="${PATH}" />`,
    '    </group>',
    '</vector>',
  ]);

files.set(
  'android/app/src/main/res/values/ic_launcher_background.xml',
  xml([
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!-- Generated by scripts/build-icons.mjs from brand/mark.json. Do not edit by hand. -->',
    '<resources>',
    `    <color name="ic_launcher_background">${BACKGROUND.toUpperCase()}</color>`,
    '</resources>',
  ]),
);

files.set('android/app/src/main/res/drawable/ic_launcher_foreground.xml', vector(FOREGROUND.toUpperCase()));
files.set('android/app/src/main/res/drawable/ic_launcher_monochrome.xml', vector('#FFFFFFFF'));

const adaptive = xml([
  '<?xml version="1.0" encoding="utf-8"?>',
  '<!-- Generated by scripts/build-icons.mjs from brand/mark.json. Do not edit by hand. -->',
  '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">',
  '    <background android:drawable="@color/ic_launcher_background" />',
  '    <foreground android:drawable="@drawable/ic_launcher_foreground" />',
  '    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />',
  '</adaptive-icon>',
]);
files.set('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', adaptive);
files.set('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml', adaptive);

const DENSITIES = [
  ['mdpi', 48],
  ['hdpi', 72],
  ['xhdpi', 96],
  ['xxhdpi', 144],
  ['xxxhdpi', 192],
];
for (const [density, size] of DENSITIES) {
  files.set(
    `android/app/src/main/res/mipmap-${density}/ic_launcher.png`,
    renderIcon(size, 'rounded', PNG_INK),
  );
  files.set(
    `android/app/src/main/res/mipmap-${density}/ic_launcher_round.png`,
    renderIcon(size, 'circle', PNG_INK),
  );
}

const faviconSvg = () => {
  const radius = 512 * MARK.geometry.legacyCornerFraction;
  const scale = (512 * PNG_INK) / INK_HEIGHT;
  return xml([
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="${MARK.glyph}">`,
    `  <rect width="512" height="512" rx="${radius.toFixed(1)}" fill="${BACKGROUND}" />`,
    `  <g transform="translate(256 256) scale(${scale.toFixed(6)})">`,
    `    <path d="${PATH}" fill="${FOREGROUND}" />`,
    '  </g>',
    '</svg>',
  ]);
};

files.set('public/favicon.svg', faviconSvg());
files.set('public/favicon-32.png', renderIcon(32, 'rounded', PNG_INK));
files.set('public/apple-touch-icon.png', renderIcon(180, 'square', PNG_INK));
files.set('public/icons/icon-192.png', renderIcon(192, 'rounded', PNG_INK));
files.set('public/icons/icon-512.png', renderIcon(512, 'rounded', PNG_INK));
files.set('public/icons/icon-maskable-512.png', renderIcon(512, 'square', PNG_INK));

files.set(
  'public/manifest.webmanifest',
  JSON.stringify(
    {
      name: WORDS.name,
      short_name: WORDS.name,
      description: WORDS.tagline,
      lang: 'ar',
      dir: 'rtl',
      start_url: '/',
      display: 'standalone',
      background_color: BACKGROUND_COLOUR.toUpperCase(),
      theme_color: THEME_COLOUR.toUpperCase(),
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    null,
    2,
  ) + '\n',
);

/* ------------------------------------------------------------------------------------------------
 * Write, or check
 * ---------------------------------------------------------------------------------------------- */

const STOCK = [
  // The stock Capacitor template that shipped with the scaffold, and the grid background nothing
  // references any more: gone so nobody wires them back in.
  'android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml',
  'android/app/src/main/res/drawable/ic_launcher_background.xml',
  ...DENSITIES.map(([density]) => `android/app/src/main/res/mipmap-${density}/ic_launcher_foreground.png`),
];

if (CHECK) {
  const stale = [];
  for (const [relative, content] of files) {
    const path = join(ROOT, relative);
    if (!existsSync(path)) {
      stale.push(`${relative}: missing`);
      continue;
    }
    const onDisk = readFileSync(path);
    const expected = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    if (!onDisk.equals(expected)) stale.push(`${relative}: out of date`);
  }
  const leftovers = STOCK.filter((relative) => existsSync(join(ROOT, relative)));
  for (const relative of leftovers) stale.push(`${relative}: stock file still here`);
  if (stale.length > 0) {
    console.error('Icons are out of date. Run: node scripts/build-icons.mjs');
    for (const line of stale) console.error(`  ${line}`);
    process.exit(1);
  }
  console.log(`icons match brand/mark.json (${files.size} files)`);
} else {
  for (const [relative, content] of files) {
    const path = join(ROOT, relative);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  console.log(`wrote ${files.size} files from brand/mark.json`);
  const leftovers = STOCK.filter((relative) => existsSync(join(ROOT, relative)));
  if (leftovers.length > 0) {
    console.log('stock icon files are still in the tree (delete them):');
    for (const relative of leftovers) console.log(`  ${relative}`);
  }
}
