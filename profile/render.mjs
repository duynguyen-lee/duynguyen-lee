import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data', 'github.json');
const CARDS_DIR = path.join(__dirname, 'cards');
const README_PATH = path.join(ROOT, 'README.md');

const FONT_400_PATH = path.join(
  ROOT,
  'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2',
);
const FONT_700_PATH = path.join(
  ROOT,
  'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2',
);

const [fontBuf400, fontBuf700] = await Promise.all([
  fs.readFile(FONT_400_PATH),
  fs.readFile(FONT_700_PATH),
]);

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function esc(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function slugify(str) {
  return String(str)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

function shortHash(text) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 7);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function lerpHex(a, b, t) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function buildSevenShades(squares) {
  // Interpolate 7 evenly-spaced shades across squares[1..4]
  const stops = [squares[1], squares[2], squares[3], squares[4]];
  const shades = [];
  for (let i = 0; i < 7; i++) {
    const pos = (i / 6) * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(pos));
    const frac = pos - idx;
    shades.push(lerpHex(stops[idx], stops[idx + 1], frac));
  }
  return shades;
}

function wrapText(text, maxChars, maxLines = 3) {
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        cur = rest.length > maxChars ? rest.slice(0, maxChars - 3).trimEnd() + '...' : rest;
        break;
      }
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, maxLines);
}

function formatNumber(n) {
  return Number(n || 0).toLocaleString('en-US');
}

function formatDateShort(iso) {
  if (!iso) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${months[m - 1]} ${d}, ${y}`;
}

function formatDateRange(start, end) {
  if (!start || !end) return 'No activity yet';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  if (start === end) return `${months[m1 - 1]} ${d1}, ${y1}`;
  if (y1 === y2) {
    return `${months[m1 - 1]} ${d1} - ${months[m2 - 1]} ${d2}, ${y2}`;
  }
  return `${months[m1 - 1]} ${d1}, ${y1} - ${months[m2 - 1]} ${d2}, ${y2}`;
}

async function buildFontFaceCss(regularChars, boldChars) {
  const uniqReg = [...new Set(regularChars)].sort().join('');
  const uniqBold = [...new Set(boldChars)].sort().join('');
  const parts = [];

  if (uniqReg.length > 0) {
    const sub = await subsetFont(fontBuf400, uniqReg, { targetFormat: 'woff2' });
    parts.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400;src:url('data:font/woff2;base64,${sub.toString('base64')}') format('woff2');}`,
    );
  }
  if (uniqBold.length > 0) {
    const sub = await subsetFont(fontBuf700, uniqBold, { targetFormat: 'woff2' });
    parts.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:700;src:url('data:font/woff2;base64,${sub.toString('base64')}') format('woff2');}`,
    );
  }
  return parts.join('');
}

function wrapSvg({ width, height, title, css, body }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <style>${css}</style>
  ${body}
</svg>
`;
}

function sampleBadge(x, y, theme) {
  const w = 104;
  const h = 22;
  return `<g class="sample-badge">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
    <rect x="${x + 8}" y="${y + 7}" width="8" height="8" rx="1.5" fill="${theme.squares[3]}"/>
    <text x="${x + 22}" y="${y + 14.5}" class="f-reg" font-size="10.5" fill="${theme.secondary}">Sample data</text>
  </g>`;
}

// ---------------------------------------------------------------------------
// Icons (simple-icons + crisp minimal line fallbacks)
// ---------------------------------------------------------------------------

const ICON_ALIAS = {
  'c++': 'cplusplus',
  'c#': 'sharp',
  java: 'openjdk',
  'node.js': 'nodedotjs',
  nodejs: 'nodedotjs',
  'next.js': 'nextdotjs',
  nextjs: 'nextdotjs',
  'vue.js': 'vuedotjs',
  tailwind: 'tailwindcss',
  postgres: 'postgresql',
  js: 'javascript',
  ts: 'typescript',
};

function findSimpleIcon(name) {
  if (!name) return null;
  const norm = String(name).trim().toLowerCase();
  const slug = ICON_ALIAS[norm] ?? norm.replace(/[^a-z0-9]/g, '');
  if (!slug) return null;
  const key = 'si' + slug.charAt(0).toUpperCase() + slug.slice(1);
  return simpleIcons[key] ?? null;
}

function renderIconMarkup(iconKey, size, color) {
  const norm = String(iconKey || '').trim().toLowerCase();
  const si = findSimpleIcon(norm);
  if (si) {
    const scale = size / 24;
    return `<g transform="scale(${scale.toFixed(4)})"><path d="${si.path}" fill="${color}"/></g>`;
  }

  const scale = size / 24;
  // Clean geometric line icons when simple-icons does not include the brand/icon
  if (norm === 'linkedin') {
    return `<g transform="scale(${scale.toFixed(4)})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="2.5" y="2.5" width="19" height="19" rx="3.5"/>
      <line x1="7.5" y1="10.5" x2="7.5" y2="16.5"/>
      <circle cx="7.5" cy="7.2" r="0.8" fill="${color}"/>
      <path d="M11.5 16.5v-6m0 2.4c0-1.6 1.2-2.4 2.5-2.4s2.5.8 2.5 2.4v3.6"/>
    </g>`;
  }
  if (norm === 'email' || norm === 'mail') {
    return `<g transform="scale(${scale.toFixed(4)})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/>
      <path d="M3.5 6.5l8.5 6.2 8.5-6.2"/>
    </g>`;
  }
  if (norm === 'sqlserver' || norm === 'mssql' || norm === 'sql server') {
    return `<g transform="scale(${scale.toFixed(4)})" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <ellipse cx="12" cy="5.5" rx="8" ry="3"/>
      <path d="M4 5.5v13c0 1.66 3.58 3 8 3s8-1.34 8-3v-13"/>
      <path d="M4 10c0 1.66 3.58 3 8 3s8-1.34 8-3"/>
      <path d="M4 14.5c0 1.66 3.58 3 8 3s8-1.34 8-3"/>
    </g>`;
  }
  if (norm === 'web' || norm === 'globe' || norm === 'website') {
    return `<g transform="scale(${scale.toFixed(4)})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="9"/>
      <line x1="3" y1="12" x2="21" y2="12"/>
      <path d="M12 3a13.5 13.5 0 0 1 0 18a13.5 13.5 0 0 1 0-18z"/>
    </g>`;
  }
  // Fallback line icon: code brackets inside a square
  return `<g transform="scale(${scale.toFixed(4)})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="2.5" y="2.5" width="19" height="19" rx="3.5"/>
    <path d="M9 8.5L5.8 12L9 15.5M15 8.5L18.2 12L15 15.5M12.8 7.5L11.2 16.5"/>
  </g>`;
}

// ---------------------------------------------------------------------------
// 5x7 Pixel Font Bitmaps
// ---------------------------------------------------------------------------

const PIXEL_FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10101', '10011', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
};

function rasterizePixelText(text) {
  const upper = String(text).toUpperCase().trim();
  const rows = Array.from({ length: 7 }, () => []);
  for (let i = 0; i < upper.length; i++) {
    const ch = upper[i];
    const glyph = PIXEL_FONT[ch] ?? PIXEL_FONT[' '];
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < glyph[r].length; c++) {
        rows[r].push(glyph[r][c] === '1' ? 1 : 0);
      }
      if (i < upper.length - 1 && ch !== ' ' && upper[i + 1] !== ' ') {
        rows[r].push(0);
      }
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Portrait 40x40 Processing with sharp
// ---------------------------------------------------------------------------

async function loadPortraitLevels(avatarRelPath) {
  const absPath = path.resolve(ROOT, avatarRelPath);
  const img = sharp(absPath);
  const meta = await img.metadata();
  const w = meta.width;
  const h = meta.height;

  // Crop cleanly around face & upper collar
  let size;
  let left;
  let top;
  if (h > w) {
    size = Math.round(w * 0.88);
    left = Math.round((w - size) / 2);
    top = Math.round(h * 0.045);
  } else {
    size = Math.round(h * 0.9);
    left = Math.round((w - size) / 2);
    top = Math.round((h - size) / 2);
  }
  size = Math.min(size, w - left, h - top);

  const N = 40;
  const { data } = await sharp(absPath)
    .extract({ left, top, width: size, height: size })
    .resize(N, N, { kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = [];
  for (let i = 0; i < N * N; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    pixels.push({ r, g, b });
  }

  // Estimate background color from top corners & upper borders
  const borderSamples = [];
  for (let x = 0; x < N; x++) {
    borderSamples.push(pixels[x]);
    borderSamples.push(pixels[N + x]);
  }
  for (let y = 0; y < Math.floor(N * 0.55); y++) {
    borderSamples.push(pixels[y * N]);
    borderSamples.push(pixels[y * N + (N - 1)]);
  }
  const median = (arr) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const bgR = median(borderSamples.map((p) => p.r));
  const bgG = median(borderSamples.map((p) => p.g));
  const bgB = median(borderSamples.map((p) => p.b));

  const isBgCandidate = (idx) => {
    const p = pixels[idx];
    const dist = Math.hypot(p.r - bgR, p.g - bgG, p.b - bgB);
    const chroma = Math.max(p.r, p.g, p.b) - Math.min(p.r, p.g, p.b);
    return dist < 52 && chroma < 28;
  };

  // Flood-fill background from upper/side perimeter so plain backdrop becomes empty squares
  const isBg = new Uint8Array(N * N);
  const queue = [];
  const enqueue = (x, y) => {
    const idx = y * N + x;
    if (isBg[idx] || !isBgCandidate(idx)) return;
    isBg[idx] = 1;
    queue.push(idx);
  };

  for (let x = 0; x < N; x++) enqueue(x, 0);
  for (let y = 0; y < Math.floor(N * 0.82); y++) {
    enqueue(0, y);
    enqueue(N - 1, y);
  }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const x = idx % N;
    const y = (idx - x) / N;
    if (x > 0) enqueue(x - 1, y);
    if (x < N - 1) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y < N - 1) enqueue(x, y + 1);
  }

  // Compute perceptual luminance for foreground pixels
  const fgLum = [];
  const lumArr = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const p = pixels[i];
    const l = 0.299 * p.r + 0.587 * p.g + 0.114 * p.b;
    lumArr[i] = l;
    if (!isBg[i]) fgLum.push(l);
  }

  fgLum.sort((a, b) => a - b);
  const pLow = fgLum[Math.floor(fgLum.length * 0.04)] ?? 0;
  const pHigh = fgLum[Math.floor(fgLum.length * 0.96)] ?? 255;
  const span = Math.max(1, pHigh - pLow);

  // Return 40x40 grid where -1 = empty background, 0..6 = darkest..brightest foreground
  const grid = [];
  for (let y = 0; y < N; y++) {
    const row = [];
    for (let x = 0; x < N; x++) {
      const idx = y * N + x;
      if (isBg[idx]) {
        row.push(-1);
      } else {
        const norm = Math.max(0, Math.min(1, (lumArr[idx] - pLow) / span));
        const adjusted = Math.pow(norm, 0.92);
        const shade = Math.min(6, Math.floor(adjusted * 7));
        row.push(shade);
      }
    }
    grid.push(row);
  }
  return grid;
}

// ---------------------------------------------------------------------------
// Sample Data Generator (used ONLY when profile/data/github.json is missing)
// ---------------------------------------------------------------------------

function buildSampleGitHubData(username) {
  const rand = mulberry32(20261221);
  const endDate = new Date('2026-12-20T00:00:00Z');
  const startDate = new Date(endDate);
  startDate.setUTCDate(startDate.getUTCDate() - 52 * 7 - endDate.getUTCDay());

  const weeks = [];
  const cursor = new Date(startDate);
  let totalContributions = 0;

  // Create a visible 18-day streak around mid-year for a crisp streak animation demo
  const streakStart = new Date('2026-08-03T00:00:00Z');
  const streakEnd = new Date('2026-08-20T00:00:00Z');

  for (let w = 0; w < 53; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      if (cursor > endDate) break;
      const iso = cursor.toISOString().slice(0, 10);
      let count = 0;
      if (cursor >= streakStart && cursor <= streakEnd) {
        count = 2 + Math.floor(rand() * 7);
      } else {
        const r = rand();
        if (r > 0.56) count = 1 + Math.floor(rand() * 2);
        if (r > 0.80) count = 3 + Math.floor(rand() * 4);
        if (r > 0.93) count = 7 + Math.floor(rand() * 6);
      }
      // Make last 5 days active for a realistic current streak
      const diffFromEnd = Math.round((endDate - cursor) / 86400000);
      if (diffFromEnd >= 0 && diffFromEnd < 5) {
        count = 2 + (diffFromEnd % 4);
      }

      const level =
        count === 0
          ? 'NONE'
          : count <= 2
            ? 'FIRST_QUARTILE'
            : count <= 4
              ? 'SECOND_QUARTILE'
              : count <= 7
                ? 'THIRD_QUARTILE'
                : 'FOURTH_QUARTILE';

      contributionDays.push({
        date: iso,
        weekday: cursor.getUTCDay(),
        contributionCount: count,
        contributionLevel: level,
      });
      totalContributions += count;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    if (contributionDays.length > 0) {
      weeks.push({
        firstDay: contributionDays[0].date,
        contributionDays,
      });
    }
  }

  // Compute streaks identically to fetch.mjs
  const allDays = weeks.flatMap((w) => w.contributionDays);
  let longest = { length: 0, start: null, end: null, dates: [] };
  let runLen = 0;
  let runStart = null;
  let runDates = [];
  for (const day of allDays) {
    if (day.contributionCount > 0) {
      if (runLen === 0) runStart = day.date;
      runLen += 1;
      runDates.push(day.date);
      if (runLen >= longest.length) {
        longest = { length: runLen, start: runStart, end: day.date, dates: [...runDates] };
      }
    } else {
      runLen = 0;
      runStart = null;
      runDates = [];
    }
  }
  let idx = allDays.length - 1;
  let curLen = 0;
  let curStart = null;
  const curEnd = allDays[idx]?.date ?? null;
  while (idx >= 0 && allDays[idx].contributionCount > 0) {
    curStart = allDays[idx].date;
    curLen += 1;
    idx -= 1;
  }

  return {
    isSample: true,
    login: username,
    stats: {
      commits: 184,
      prs: 19,
      issues: 12,
      stars: 8,
      repos: 7,
      followers: 14,
    },
    languages: [
      { name: 'TypeScript', size: 42000 },
      { name: 'JavaScript', size: 28000 },
      { name: 'Python', size: 17000 },
      { name: 'HTML', size: 8000 },
      { name: 'CSS', size: 5000 },
    ],
    calendar: {
      totalContributions,
      weeks,
    },
    streaks: {
      current: { length: curLen, start: curStart, end: curEnd },
      longest,
      rangeStart: allDays[0]?.date ?? null,
      rangeEnd: allDays[allDays.length - 1]?.date ?? null,
    },
    repositories: [],
  };
}

// ---------------------------------------------------------------------------
// Card 1: Header (1280 x 420)
// ---------------------------------------------------------------------------

async function renderHeaderCard(config, theme, mode, portraitGrid) {
  const W = 1280;
  const H = 420;
  const shades = buildSevenShades(theme.squares);
  // Light mode: shades[0] is bright pink, shades[6] is dark crimson -> flip so dark photo pixels get shades[6]
  // Dark mode:  shades[0] is dark crimson, shades[6] is bright coral -> direct so dark photo pixels get shades[0]
  const shadeFor = (val) => {
    if (val < 0) return theme.squares[0];
    return mode === 'light' ? shades[6 - val] : shades[val];
  };

  // Portrait 40x40 on left
  const pX = 52;
  const pY = 50;
  const pCell = 8;
  const pSize = 6.4;
  const pWaveCount = 24;
  const portraitRects = [];
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const val = portraitGrid[y][x];
      const fill = shadeFor(val);
      const rx = (pX + x * pCell).toFixed(1);
      const ry = (pY + y * pCell).toFixed(1);
      const wave = Math.min(pWaveCount - 1, Math.floor(((x + y) / 79) * pWaveCount));
      portraitRects.push(
        `<rect x="${rx}" y="${ry}" width="${pSize}" height="${pSize}" rx="1.5" fill="${fill}" class="pq pw${wave}"/>`,
      );
    }
  }

  // Right side: 5x7 pixel name on contribution grid
  const textMatrix = rasterizePixelText(config.name);
  const textCols = textMatrix[0].length;
  const padCols = 2;
  const padRows = 2;
  const gridCols = textCols + padCols * 2;
  const gridRows = 7 + padRows * 2;

  const rightX = 420;
  const rightMaxW = W - rightX - 48; // 812px
  const cell = Math.min(13.6, rightMaxW / gridCols);
  const sq = +(cell * 0.8).toFixed(2);
  const gridW = gridCols * cell;
  const gridX = rightX + Math.max(0, (rightMaxW - gridW) / 2);
  const gridY = 64;

  const rand = mulberry32(133742);
  const nameGridParts = [];
  const colBuckets = 24;

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const gx = (gridX + c * cell).toFixed(2);
      const gy = (gridY + r * cell).toFixed(2);
      const tr = r - padRows;
      const tc = c - padCols;
      const isLetter =
        tr >= 0 && tr < 7 && tc >= 0 && tc < textCols && textMatrix[tr][tc] === 1;

      const bucket = Math.min(colBuckets - 1, Math.floor((c / gridCols) * colBuckets));
      const rndVal = rand();
      const bgLevel = rndVal < 0.42 ? 0 : rndVal < 0.72 ? 1 : rndVal < 0.90 ? 2 : 3;

      // Base empty contribution square always present
      nameGridParts.push(
        `<rect x="${gx}" y="${gy}" width="${sq}" height="${sq}" rx="2.2" fill="${theme.squares[0]}"/>`,
      );

      // Random contribution graph square that starts visible and fades down as name lights up
      if (bgLevel > 0) {
        nameGridParts.push(
          `<rect x="${gx}" y="${gy}" width="${sq}" height="${sq}" rx="2.2" fill="${theme.squares[bgLevel]}" class="bgc bc${bucket}"/>`,
        );
      }

      if (isLetter) {
        const letterColor = mode === 'light' ? theme.squares[4] : theme.squares[4];
        const sheenColor = mode === 'light' ? '#FFFFFF' : '#FFF4F2';
        nameGridParts.push(
          `<rect x="${gx}" y="${gy}" width="${sq}" height="${sq}" rx="2.2" fill="${letterColor}" class="nl nb${bucket}"/>`,
        );
        nameGridParts.push(
          `<rect x="${gx}" y="${gy}" width="${sq}" height="${sq}" rx="2.2" fill="${sheenColor}" class="ns ns${bucket}"/>`,
        );
      }
    }
  }

  const infoY = Math.round(gridY + gridRows * cell + 36);
  const roleLines = wrapText(config.role, 54, 2);
  const locationText = config.location;
  const handleText = `@${config.username}`;
  const headerTag = 'PROFILE // GITHUB README';

  const regChars = headerTag + roleLines.join('') + locationText + handleText;
  const boldChars = roleLines.join('') + handleText;
  const fontCss = await buildFontFaceCss(regChars, boldChars);

  const cycle = 14;
  const pDelayRules = Array.from({ length: pWaveCount }, (_, i) => {
    const d = (i * 0.07).toFixed(2);
    return `.pw${i}{animation-delay:${d}s}`;
  }).join('');

  const cDelayRules = Array.from({ length: colBuckets }, (_, i) => {
    const dBg = (i * 0.045).toFixed(2);
    const dLit = (0.9 + i * 0.065).toFixed(2);
    const dSheen = (2.8 + i * 0.055).toFixed(2);
    return `.bc${i}{animation-delay:${dBg}s}.nb${i}{animation-delay:${dLit}s}.ns${i}{animation-delay:${dSheen}s}`;
  }).join('');

  const css = `
    ${fontCss}
    .f-reg{font-family:'JetBrains Mono',monospace;font-weight:400}
    .f-bold{font-family:'JetBrains Mono',monospace;font-weight:700}
    .pq{transform-box:fill-box;transform-origin:center;opacity:1;animation:pqPop ${cycle}s ease-in-out infinite both}
    .bgc{opacity:0;animation:bgFade ${cycle}s ease-in-out infinite both}
    .nl{transform-box:fill-box;transform-origin:center;opacity:1;animation:nlLit ${cycle}s ease-in-out infinite both}
    .ns{opacity:0;animation:nsSweep ${cycle}s ease-in-out infinite both}
    .meta{opacity:1;animation:metaIn ${cycle}s ease-in-out infinite both}
    ${pDelayRules}
    ${cDelayRules}
    @keyframes pqPop{
      0%{opacity:0;transform:scale(.35)}
      5%{opacity:1;transform:scale(1.06)}
      7%,85%{opacity:1;transform:scale(1)}
      91%,100%{opacity:0;transform:scale(.35)}
    }
    @keyframes bgFade{
      0%,8%{opacity:.95}
      18%,86%{opacity:0}
      94%,100%{opacity:.95}
    }
    @keyframes nlLit{
      0%{opacity:0;transform:scale(.4)}
      4%{opacity:1;transform:scale(1.12)}
      7%,84%{opacity:1;transform:scale(1)}
      90%,100%{opacity:0;transform:scale(.4)}
    }
    @keyframes nsSweep{
      0%,100%{opacity:0}
      4%{opacity:.65}
      10%{opacity:0}
    }
    @keyframes metaIn{
      0%,12%{opacity:0;transform:translateY(6px)}
      20%,86%{opacity:1;transform:translateY(0)}
      92%,100%{opacity:0;transform:translateY(4px)}
    }
    @media (prefers-reduced-motion:reduce){
      .pq,.nl,.meta{animation:none!important;opacity:1!important;transform:none!important}
      .bgc,.ns{animation:none!important;opacity:0!important}
    }
  `;

  const roleSvg = roleLines
    .map(
      (line, idx) =>
        `<text x="${gridX.toFixed(1)}" y="${infoY + idx * 28}" class="f-bold" font-size="20" fill="${theme.text}">${esc(line)}</text>`,
    )
    .join('\n    ');

  const subY = infoY + roleLines.length * 28 + 16;

  // Pixel pin icon + location + handle pill
  const body = `
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  <!-- Portrait frame -->
  <rect x="${pX - 10}" y="${pY - 10}" width="${40 * pCell + 18.4}" height="${40 * pCell + 18.4}" rx="12" fill="none" stroke="${theme.border}" stroke-width="1"/>
  <g>${portraitRects.join('')}</g>

  <!-- Right header tag -->
  <g>
    <rect x="${gridX.toFixed(1)}" y="34" width="10" height="10" rx="2" fill="${theme.squares[3]}"/>
    <rect x="${(gridX + 14).toFixed(1)}" y="34" width="10" height="10" rx="2" fill="${theme.squares[2]}"/>
    <rect x="${(gridX + 28).toFixed(1)}" y="34" width="10" height="10" rx="2" fill="${theme.squares[1]}"/>
    <text x="${(gridX + 48).toFixed(1)}" y="43" class="f-reg" font-size="11.5" letter-spacing="1.2" fill="${theme.secondary}">${esc(headerTag)}</text>
  </g>

  <!-- 5x7 pixel name grid -->
  <g>${nameGridParts.join('')}</g>

  <!-- Role & Location -->
  <g class="meta">
    ${roleSvg}
    <g transform="translate(${gridX.toFixed(1)}, ${subY})">
      <!-- Pixel square location pin -->
      <rect x="0" y="2" width="12" height="12" rx="2.5" fill="none" stroke="${theme.squares[3]}" stroke-width="1.8"/>
      <rect x="4" y="6" width="4" height="4" rx="1" fill="${theme.squares[3]}"/>
      <text x="20" y="12.5" class="f-reg" font-size="14.5" fill="${theme.secondary}">${esc(locationText)}</text>

      <!-- Handle pill -->
      <rect x="196" y="-5" width="${Math.max(148, handleText.length * 9.2 + 28).toFixed(0)}" height="26" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
      <rect x="206" y="4" width="8" height="8" rx="1.5" fill="${theme.squares[4]}"/>
      <text x="220" y="12.5" class="f-bold" font-size="13" fill="${theme.text}">${esc(handleText)}</text>
    </g>
  </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.name} - ${config.role} (${config.location})`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 2: About — git log --graph panel (1280 x auto)
// ---------------------------------------------------------------------------

async function renderAboutCard(config, theme) {
  const W = 1280;
  const commits = config.about ?? [];
  const headerCmd = '$ git log --graph --oneline';
  const branchTag = 'main';
  const headLabel = '(HEAD -> main)';

  const prepared = commits.map((c, idx) => {
    const hash = shortHash(c.message);
    const maxChars = idx === 0 ? 86 : 98;
    const lines = wrapText(c.message, maxChars, 2);
    return { ...c, hash, lines, isHead: idx === 0 };
  });

  const topPad = 76;
  const rowGap = 22;
  let curY = topPad;
  const rows = prepared.map((item) => {
    const y = curY;
    const h = item.lines.length === 1 ? 34 : 56;
    curY += h + rowGap;
    return { ...item, y, h };
  });
  const H = Math.max(240, curY + 18);

  const railX = 54;
  const railTop = rows[0] ? rows[0].y + 8 : topPad;
  const railBottom = rows.length > 0 ? rows[rows.length - 1].y + 8 : topPad;
  const railLen = Math.max(1, railBottom - railTop);

  const regChars =
    headerCmd +
    branchTag +
    headLabel +
    rows.map((r) => r.hash + r.lines.join('') + r.date).join('');
  const boldChars = headerCmd + branchTag + headLabel + rows.map((r) => r.hash).join('');
  const fontCss = await buildFontFaceCss(regChars, boldChars);

  const cycle = 13;
  const rowDelayCss = rows
    .map((_, i) => `.cr${i}{animation-delay:${(0.35 + i * 0.42).toFixed(2)}s}`)
    .join('');

  const css = `
    ${fontCss}
    .f-reg{font-family:'JetBrains Mono',monospace;font-weight:400}
    .f-bold{font-family:'JetBrains Mono',monospace;font-weight:700}
    .rail{stroke-dasharray:${railLen};stroke-dashoffset:0;animation:drawRail ${cycle}s ease-in-out infinite both}
    .crow{opacity:1;animation:commitIn ${cycle}s ease-in-out infinite both}
    .cnode{transform-box:fill-box;transform-origin:center;opacity:1;animation:nodePop ${cycle}s ease-in-out infinite both}
    ${rowDelayCss}
    @keyframes drawRail{
      0%,3%{stroke-dashoffset:${railLen}}
      22%,85%{stroke-dashoffset:0}
      93%,100%{stroke-dashoffset:${railLen}}
    }
    @keyframes commitIn{
      0%{opacity:0;transform:translateX(-10px)}
      6%,84%{opacity:1;transform:translateX(0)}
      91%,100%{opacity:0;transform:translateX(-6px)}
    }
    @keyframes nodePop{
      0%{opacity:0;transform:scale(.25)}
      5%{opacity:1;transform:scale(1.18)}
      8%,84%{opacity:1;transform:scale(1)}
      91%,100%{opacity:0;transform:scale(.25)}
    }
    @media (prefers-reduced-motion:reduce){
      .rail{animation:none!important;stroke-dashoffset:0!important}
      .crow,.cnode{animation:none!important;opacity:1!important;transform:none!important}
    }
  `;

  const commitSvg = rows
    .map((r, i) => {
      const nodeFill = r.isHead ? theme.squares[4] : theme.squares[3];
      const msgStartX = r.isHead ? 290 : 162;
      const dateW = Math.max(66, r.date.length * 8.2 + 20);
      const dateX = W - 40 - dateW;

      const msgLines = r.lines
        .map(
          (line, li) =>
            `<text x="${li === 0 ? msgStartX : 162}" y="${r.y + 13 + li * 22}" class="f-reg" font-size="14" fill="${theme.text}">${esc(line)}</text>`,
        )
        .join('');

      const headBadge = r.isHead
        ? `<rect x="158" y="${r.y - 4}" width="122" height="24" rx="4" fill="${theme.squares[0]}" stroke="${theme.squares[3]}" stroke-width="1"/>
           <text x="166" y="${r.y + 12}" class="f-bold" font-size="12" fill="${theme.squares[4]}">${esc(headLabel)}</text>`
        : '';

      const headGlow = r.isHead
        ? `<rect x="${railX - 10}" y="${r.y - 2}" width="20" height="20" rx="4.5" fill="none" stroke="${theme.squares[2]}" stroke-width="1.5" class="cnode cr${i}"/>`
        : '';

      return `<g>
        ${headGlow}
        <rect x="${railX - 6}" y="${r.y + 2}" width="12" height="12" rx="2.5" fill="${nodeFill}" class="cnode cr${i}"/>
        <g class="crow cr${i}">
          <text x="82" y="${r.y + 13}" class="f-bold" font-size="14" fill="${theme.squares[3]}">${esc(r.hash)}</text>
          ${headBadge}
          ${msgLines}
          <rect x="${dateX.toFixed(0)}" y="${r.y - 4}" width="${dateW.toFixed(0)}" height="24" rx="4" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
          <text x="${(dateX + dateW / 2).toFixed(1)}" y="${r.y + 12}" text-anchor="middle" class="f-reg" font-size="11.5" fill="${theme.secondary}">${esc(r.date)}</text>
        </g>
      </g>`;
    })
    .join('\n  ');

  const body = `
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  <!-- Top bar -->
  <line x1="24" y1="52" x2="${W - 24}" y2="52" stroke="${theme.border}" stroke-width="1"/>
  <rect x="28" y="20" width="11" height="11" rx="2.2" fill="${theme.squares[4]}"/>
  <rect x="44" y="20" width="11" height="11" rx="2.2" fill="${theme.squares[3]}"/>
  <rect x="60" y="20" width="11" height="11" rx="2.2" fill="${theme.squares[2]}"/>
  <text x="86" y="30" class="f-bold" font-size="13.5" fill="${theme.text}">${esc(headerCmd)}</text>
  <rect x="${W - 92}" y="14" width="64" height="24" rx="5" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
  <text x="${W - 60}" y="30" text-anchor="middle" class="f-bold" font-size="12" fill="${theme.squares[3]}">${esc(branchTag)}</text>

  <!-- Branch vertical line -->
  <line x1="${railX}" y1="${railTop}" x2="${railX}" y2="${railBottom}" stroke="${theme.squares[2]}" stroke-width="3" stroke-linecap="square" class="rail"/>

  ${commitSvg}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `About ${config.name} - git log`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 3: Stack — 8 square tiles per row, flipping in one by one (1280 x auto)
// ---------------------------------------------------------------------------

async function renderStackCard(config, theme) {
  const W = 1280;
  const cols = 8;
  const stack = config.stack ?? [];
  const isEmpty = stack.length === 0;
  const rowsCount = isEmpty ? 1 : Math.ceil(stack.length / cols);

  const padX = 40;
  const gap = 16;
  const tileSize = Math.floor((W - padX * 2 - gap * (cols - 1)) / cols); // 136px
  const topOffset = 68;
  const H = topOffset + rowsCount * tileSize + (rowsCount - 1) * gap + 32;

  const titleText = 'STACK';
  const subtitleText = isEmpty
    ? 'Nothing listed yet - currently building core fundamentals (edit profile/config.json)'
    : `${stack.length} tools & technologies`;

  const regChars = titleText + subtitleText + stack.map((s) => s.name).join('') + 'slot012345678';
  const boldChars = titleText + stack.map((s) => s.name).join('');
  const fontCss = await buildFontFaceCss(regChars, boldChars);

  const totalTiles = isEmpty ? cols : stack.length;
  const cycle = 12;
  const delayStep = totalTiles > 8 ? 0.1 : 0.14;
  const delayRules = Array.from({ length: totalTiles }, (_, i) => {
    const d = (i * delayStep).toFixed(2);
    return `.st${i}{animation-delay:${d}s}`;
  }).join('');

  const css = `
    ${fontCss}
    .f-reg{font-family:'JetBrains Mono',monospace;font-weight:400}
    .f-bold{font-family:'JetBrains Mono',monospace;font-weight:700}
    .tile{transform-box:fill-box;transform-origin:center;opacity:1;animation:flipIn ${cycle}s ease-in-out infinite both}
    ${delayRules}
    @keyframes flipIn{
      0%{opacity:0;transform:scaleX(0) scaleY(.92)}
      6%{opacity:1;transform:scaleX(1.04) scaleY(1)}
      9%,83%{opacity:1;transform:scaleX(1) scaleY(1)}
      90%,100%{opacity:0;transform:scaleX(0) scaleY(.92)}
    }
    @media (prefers-reduced-motion:reduce){
      .tile{animation:none!important;opacity:1!important;transform:none!important}
    }
  `;

  const tilesSvg = [];
  if (isEmpty) {
    for (let i = 0; i < cols; i++) {
      const tx = padX + i * (tileSize + gap);
      const ty = topOffset;
      const cx = tx + tileSize / 2;
      const cy = ty + tileSize / 2;
      const accentDot = theme.squares[Math.min(2, (i % 3))];
      tilesSvg.push(`<g class="tile st${i}">
        <rect x="${tx}" y="${ty}" width="${tileSize}" height="${tileSize}" rx="12" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1.2" stroke-dasharray="5 4"/>
        <rect x="${tx + 12}" y="${ty + 12}" width="8" height="8" rx="1.8" fill="${accentDot}"/>
        <line x1="${cx - 10}" y1="${cy - 8}" x2="${cx + 10}" y2="${cy - 8}" stroke="${theme.border}" stroke-width="2" stroke-linecap="round"/>
        <line x1="${cx}" y1="${cy - 18}" x2="${cx}" y2="${cy + 2}" stroke="${theme.border}" stroke-width="2" stroke-linecap="round"/>
        <text x="${cx}" y="${ty + tileSize - 22}" text-anchor="middle" class="f-reg" font-size="11" fill="${theme.secondary}">slot 0${i + 1}</text>
      </g>`);
    }
  } else {
    for (let i = 0; i < stack.length; i++) {
      const item = stack[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const tx = padX + col * (tileSize + gap);
      const ty = topOffset + row * (tileSize + gap);
      const iconSize = 42;
      const ix = tx + (tileSize - iconSize) / 2;
      const iy = ty + 28;
      const iconMarkup = renderIconMarkup(item.icon || item.name, iconSize, theme.squares[4]);
      const label = item.name.length > 13 ? item.name.slice(0, 12) + '.' : item.name;
      tilesSvg.push(`<g class="tile st${i}">
        <rect x="${tx}" y="${ty}" width="${tileSize}" height="${tileSize}" rx="12" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
        <rect x="${tx + 10}" y="${ty + 10}" width="7" height="7" rx="1.5" fill="${theme.squares[2]}"/>
        <g transform="translate(${ix.toFixed(1)}, ${iy.toFixed(1)})">${iconMarkup}</g>
        <text x="${tx + tileSize / 2}" y="${ty + tileSize - 20}" text-anchor="middle" class="f-bold" font-size="12.5" fill="${theme.text}">${esc(label)}</text>
      </g>`);
    }
  }

  const body = `
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  <rect x="40" y="26" width="12" height="12" rx="2.5" fill="${theme.squares[4]}"/>
  <text x="62" y="37" class="f-bold" font-size="15" letter-spacing="1" fill="${theme.text}">${esc(titleText)}</text>
  <text x="${W - 40}" y="37" text-anchor="end" class="f-reg" font-size="12.5" fill="${theme.secondary}">${esc(subtitleText)}</text>
  ${tilesSvg.join('\n  ')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `Tech Stack - ${config.name}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 4: Stats — half width (630 x 360), stacked square towers on log scale
// ---------------------------------------------------------------------------

async function renderStatsCard(config, theme, ghData) {
  const W = 630;
  const H = 360;
  const stats = ghData.stats;
  const items = [
    { label: 'Commits', value: stats.commits ?? 0 },
    { label: 'PRs', value: stats.prs ?? 0 },
    { label: 'Issues', value: stats.issues ?? 0 },
    { label: 'Stars', value: stats.stars ?? 0 },
    { label: 'Repos', value: stats.repos ?? 0 },
  ];

  const maxLevels = 10;
  const maxVal = Math.max(50, ...items.map((it) => it.value));
  const denom = Math.log10(maxVal + 1);

  const towers = items.map((it) => {
    let levels = 0;
    if (it.value > 0) {
      levels = Math.max(1, Math.min(maxLevels, Math.round((Math.log10(it.value + 1) / denom) * maxLevels)));
    }
    return { ...it, levels, formatted: formatNumber(it.value) };
  });

  const titleText = 'STATS';
  const noteText = 'log scale';
  const sampleText = ghData.isSample ? 'Sample data' : '';
  const regChars =
    titleText + noteText + sampleText + towers.map((t) => t.label + t.formatted).join('');
  const boldChars = titleText + towers.map((t) => t.formatted).join('');
  const fontCss = await buildFontFaceCss(regChars, boldChars);

  const cycle = 12;
  const sq = 16;
  const gapX = 4;
  const gapY = 4;
  const towerCols = 3; // 3 squares wide per tower = 56px wide
  const towerW = towerCols * sq + (towerCols - 1) * gapX; // 56px
  const baseLineY = 294;
  const stepY = sq + gapY; // 20px
  const leftMargin = 48;
  const usableW = W - leftMargin * 2;
  const colStep = usableW / items.length;

  const delaySet = new Set();
  const towerMarkup = [];

  for (let ti = 0; ti < towers.length; ti++) {
    const t = towers[ti];
    const centerX = leftMargin + colStep * (ti + 0.5);
    const startX = centerX - towerW / 2;

    // Empty faint ghost slot baseline (3 squares)
    for (let c = 0; c < towerCols; c++) {
      const bx = startX + c * (sq + gapX);
      towerMarkup.push(
        `<rect x="${bx.toFixed(1)}" y="${(baseLineY - sq).toFixed(1)}" width="${sq}" height="${sq}" rx="3" fill="${theme.squares[0]}"/>`,
      );
    }

    // Stacked blocks dropping in from above
    for (let lv = 0; lv < t.levels; lv++) {
      const by = baseLineY - (lv + 1) * stepY + gapY;
      const shadeIdx = Math.min(4, 1 + Math.floor((lv / Math.max(1, maxLevels - 1)) * 3.6));
      const fill = theme.squares[shadeIdx];
      const dClass = `td_${ti}_${lv}`;
      const delaySec = (ti * 0.16 + lv * 0.085).toFixed(2);
      delaySet.add(`.${dClass}{animation-delay:${delaySec}s}`);

      const rowSquares = [];
      for (let c = 0; c < towerCols; c++) {
        const bx = startX + c * (sq + gapX);
        rowSquares.push(
          `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${sq}" height="${sq}" rx="3" fill="${fill}"/>`,
        );
      }
      towerMarkup.push(`<g class="blk ${dClass}">${rowSquares.join('')}</g>`);
    }

    // Value label perched right on top of the tower
    const topY = baseLineY - Math.max(1, t.levels) * stepY - 10;
    const valClass = `tv_${ti}`;
    const valDelay = (ti * 0.16 + t.levels * 0.085 + 0.12).toFixed(2);
    delaySet.add(`.${valClass}{animation-delay:${valDelay}s}`);

    towerMarkup.push(
      `<text x="${centerX.toFixed(1)}" y="${topY.toFixed(1)}" text-anchor="middle" class="f-bold tval ${valClass}" font-size="16" fill="${theme.text}">${esc(t.formatted)}</text>`,
    );
    towerMarkup.push(
      `<text x="${centerX.toFixed(1)}" y="${baseLineY + 28}" text-anchor="middle" class="f-reg" font-size="12.5" fill="${theme.secondary}">${esc(t.label)}</text>`,
    );
  }

  const css = `
    ${fontCss}
    .f-reg{font-family:'JetBrains Mono',monospace;font-weight:400}
    .f-bold{font-family:'JetBrains Mono',monospace;font-weight:700}
    .blk{opacity:1;animation:dropIn ${cycle}s cubic-bezier(.22,1,.36,1) infinite both}
    .tval{opacity:1;animation:valIn ${cycle}s ease-out infinite both}
    ${[...delaySet].join('')}
    @keyframes dropIn{
      0%{opacity:0;transform:translateY(-28px)}
      6%,83%{opacity:1;transform:translateY(0)}
      91%,100%{opacity:0;transform:translateY(10px)}
    }
    @keyframes valIn{
      0%{opacity:0;transform:translateY(-8px)}
      6%,83%{opacity:1;transform:translateY(0)}
      91%,100%{opacity:0;transform:translateY(4px)}
    }
    @media (prefers-reduced-motion:reduce){
      .blk,.tval{animation:none!important;opacity:1!important;transform:none!important}
    }
  `;

  const body = `
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  <rect x="28" y="24" width="12" height="12" rx="2.5" fill="${theme.squares[4]}"/>
  <text x="50" y="35" class="f-bold" font-size="15" letter-spacing="1" fill="${theme.text}">${esc(titleText)}</text>
  <text x="116" y="35" class="f-reg" font-size="11.5" fill="${theme.secondary}">${esc(noteText)}</text>
  ${ghData.isSample ? sampleBadge(W - 132, 19, theme) : ''}
  <line x1="28" y1="${baseLineY + 6}" x2="${W - 28}" y2="${baseLineY + 6}" stroke="${theme.border}" stroke-width="1"/>
  ${towerMarkup.join('\n  ')}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `GitHub Stats - ${config.name}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 5: Languages — half width (630 x 360), 10x10 waffle grid (1% each)
// ---------------------------------------------------------------------------

function allocatePercentages(languages, maxSlots = 5) {
  const positive = (languages ?? []).filter((l) => l.size > 0);
  if (positive.length === 0) return [];

  const total = positive.reduce((s, l) => s + l.size, 0);
  const top = positive.slice(0, maxSlots);
  const restSize = positive.slice(maxSlots).reduce((s, l) => s + l.size, 0);
  const buckets = [...top.map((l) => ({ name: l.name, size: l.size }))];
  if (restSize > 0) {
    buckets.push({ name: 'Other', size: restSize });
  }

  // Largest-remainder rounding so percentages sum to exactly 100
  const exact = buckets.map((b) => ({
    ...b,
    raw: (b.size / total) * 100,
  }));
  const floored = exact.map((b) => ({
    ...b,
    pct: Math.floor(b.raw),
    rem: b.raw - Math.floor(b.raw),
  }));
  let remaining = 100 - floored.reduce((s, b) => s + b.pct, 0);
  const order = [...floored].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < remaining; i++) {
    order[i % order.length].pct += 1;
  }

  return floored.filter((b) => b.pct > 0);
}

async function renderLanguagesCard(config, theme, mode, ghData) {
  const W = 630;
  const H = 360;
  const langs = allocatePercentages(ghData.languages, 5);

  // Distinct shades derived from the theme palette so all squares stay harmonious
  const palette =
    mode === 'light'
      ? [
          theme.squares[4],
          theme.squares[3],
          theme.squares[2],
          theme.squares[1],
          lerpHex(theme.squares[2], theme.secondary, 0.55),
          theme.secondary,
        ]
      : [
          theme.squares[4],
          theme.squares[3],
          theme.squares[2],
          theme.squares[1],
          lerpHex(theme.squares[2], theme.secondary, 0.45),
          theme.secondary,
        ];

  const cells = [];
  for (let i = 0; i < langs.length; i++) {
    for (let k = 0; k < langs[i].pct; k++) {
      cells.push({ color: palette[i % palette.length], langIdx: i });
    }
  }
  while (cells.length < 100) {
    cells.push({ color: theme.squares[0], langIdx: -1 });
  }

  const titleText = 'LANGUAGES';
  const emptyMsg = 'No public code data yet';
  const sampleText = ghData.isSample ? 'Sample data' : '';
  const legendStrings = langs.map((l) => `${l.name}${l.pct}%`).join('');
  const regChars = titleText + sampleText + legendStrings + (langs.length === 0 ? emptyMsg : '');
  const boldChars = titleText + langs.map((l) => `${l.pct}%`).join('');
  const fontCss = await buildFontFaceCss(regChars, boldChars);

  const cycle = 12;
  const waveBuckets = 25;
  const gridX = 36;
  const gridY = 76;
  const cellStep = 24;
  const sq = 20;

  const delayCss = Array.from({ length: waveBuckets }, (_, i) => {
    const d = (i * 0.085).toFixed(2);
    return `.lw${i}{animation-delay:${d}s}`;
  }).join('');

  const legendDelayCss = langs
    .map((_, i) => `.lg${i}{animation-delay:${(0.3 + i * 0.3).toFixed(2)}s}`)
    .join('');

  const css = `
    ${fontCss}
    .f-reg{font-family:'JetBrains Mono',monospace;font-weight:400}
    .f-bold{font-family:'JetBrains Mono',monospace;font-weight:700}
    .lsq{transform-box:fill-box;transform-origin:center;opacity:1;animation:sqPop ${cycle}s ease-in-out infinite both}
    .lrow{opacity:1;animation:legIn ${cycle}s ease-in-out infinite both}
    ${delayCss}
    ${legendDelayCss}
    @keyframes sqPop{
      0%{opacity:0;transform:scale(.25)}
      4%{opacity:1;transform:scale(1.08)}
      7%,84%{opacity:1;transform:scale(1)}
      91%,100%{opacity:0;transform:scale(.25)}
    }
    @keyframes legIn{
      0%{opacity:0;transform:translateX(8px)}
      6%,84%{opacity:1;transform:translateX(0)}
      91%,100%{opacity:0;transform:translateX(4px)}
    }
    @media (prefers-reduced-motion:reduce){
      .lsq,.lrow{animation:none!important;opacity:1!important;transform:none!important}
    }
  `;

  const gridRects = [];
  for (let idx = 0; idx < 100; idx++) {
    const r = Math.floor(idx / 10);
    const c = idx % 10;
    const x = gridX + c * cellStep;
    const y = gridY + r * cellStep;
    const bucket = Math.min(waveBuckets - 1, Math.floor((idx / 100) * waveBuckets));
    gridRects.push(
      `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3.5" fill="${theme.squares[0]}"/>`,
    );
    if (cells[idx].langIdx >= 0) {
      gridRects.push(
        `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3.5" fill="${cells[idx].color}" class="lsq lw${bucket}"/>`,
      );
    }
  }

  const legX = 312;
  const legY = 92;
  const legendSvg =
    langs.length === 0
      ? `<text x="${legX}" y="${legY + 20}" class="f-reg" font-size="13.5" fill="${theme.secondary}">${esc(emptyMsg)}</text>`
      : langs
          .map((l, i) => {
            const y = legY + i * 38;
            const color = palette[i % palette.length];
            const barMaxW = 140;
            const barW = Math.max(6, Math.round((l.pct / 100) * barMaxW));
            return `<g class="lrow lg${i}">
              <rect x="${legX}" y="${y}" width="14" height="14" rx="3" fill="${color}"/>
              <text x="${legX + 24}" y="${y + 12}" class="f-reg" font-size="13.5" fill="${theme.text}">${esc(l.name)}</text>
              <text x="${W - 36}" y="${y + 12}" text-anchor="end" class="f-bold" font-size="13.5" fill="${theme.text}">${l.pct}%</text>
              <rect x="${legX + 24}" y="${y + 19}" width="${W - 36 - (legX + 24)}" height="4" rx="2" fill="${theme.squares[0]}"/>
              <rect x="${legX + 24}" y="${y + 19}" width="${Math.min(W - 36 - (legX + 24), Math.max(8, Math.round(((W - 36 - (legX + 24)) * l.pct) / 100)))}" height="4" rx="2" fill="${color}"/>
            </g>`;
          })
          .join('\n  ');

  const body = `
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  <rect x="28" y="24" width="12" height="12" rx="2.5" fill="${theme.squares[4]}"/>
  <text x="50" y="35" class="f-bold" font-size="15" letter-spacing="1" fill="${theme.text}">${esc(titleText)}</text>
  ${ghData.isSample ? sampleBadge(W - 132, 19, theme) : ''}
  <g>${gridRects.join('')}</g>
  ${legendSvg}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `Top Languages - ${config.name}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 6: Streak — full year graph + longest streak sequential light-up (1280 x 296)
// ---------------------------------------------------------------------------

function levelToIndex(levelStr, count) {
  switch (levelStr) {
    case 'FIRST_QUARTILE':
      return 1;
    case 'SECOND_QUARTILE':
      return 2;
    case 'THIRD_QUARTILE':
      return 3;
    case 'FOURTH_QUARTILE':
      return 4;
    case 'NONE':
      return 0;
    default:
      if (!count) return 0;
      if (count <= 2) return 1;
      if (count <= 5) return 2;
      if (count <= 9) return 3;
      return 4;
  }
}

async function renderStreakCard(config, theme, mode, ghData) {
  const W = 1280;
  const H = 296;
  const weeks = ghData.calendar?.weeks ?? [];
  const totalContrib = ghData.calendar?.totalContributions ?? 0;
  const streaks = ghData.streaks ?? {
    current: { length: 0, start: null, end: null },
    longest: { length: 0, start: null, end: null, dates: [] },
    rangeStart: null,
    rangeEnd: null,
  };

  const longestDates = streaks.longest?.dates ?? [];
  const longestIndexMap = new Map(longestDates.map((d, i) => [d, i]));

  const titleText = 'CONTRIBUTIONS & STREAK';
  const sampleText = ghData.isSample ? 'Sample data' : '';
  const totalNum = formatNumber(totalContrib);
  const totalRange = formatDateRange(streaks.rangeStart, streaks.rangeEnd);
  const curNum = `${streaks.current.length} ${streaks.current.length === 1 ? 'day' : 'days'}`;
  const curRange =
    streaks.current.length > 0
      ? formatDateRange(streaks.current.start, streaks.current.end)
      : 'No active streak';
  const longNum = `${streaks.longest.length} ${streaks.longest.length === 1 ? 'day' : 'days'}`;
  const longRange =
    streaks.longest.length > 0
      ? formatDateRange(streaks.longest.start, streaks.longest.end)
      : 'No streak yet';

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayLabels = ['Mon', 'Wed', 'Fri'];
  const statLabels = ['Total Contributions', 'Current Streak', 'Longest Streak', 'Less', 'More'];

  const regChars =
    titleText +
    sampleText +
    totalNum +
    totalRange +
    curNum +
    curRange +
    longNum +
    longRange +
    months.join('') +
    dayLabels.join('') +
    statLabels.join('');
  const boldChars = titleText + totalNum + curNum + longNum + 'Longest Streak';
  const fontCss = await buildFontFaceCss(regChars, boldChars);

  const cycle = 14;
  const gridX = 64;
  const gridY = 98;
  const cell = 15;
  const sq = 12;
  const weekBuckets = 27;

  const weekDelayCss = Array.from({ length: weekBuckets }, (_, i) => {
    const d = (i * 0.065).toFixed(2);
    return `.gw${i}{animation-delay:${d}s}`;
  }).join('');

  const streakCount = Math.max(1, longestDates.length);
  const streakStep = Math.min(0.11, 2.2 / streakCount);
  const streakDelayCss = longestDates
    .map((_, i) => `.ls${i}{animation-delay:${(2.15 + i * streakStep).toFixed(2)}s}`)
    .join('');

  const css = `
    ${fontCss}
    .f-reg{font-family:'JetBrains Mono',monospace;font-weight:400}
    .f-bold{font-family:'JetBrains Mono',monospace;font-weight:700}
    .gcell{transform-box:fill-box;transform-origin:center;opacity:1;animation:gPop ${cycle}s ease-in-out infinite both}
    .sfire{transform-box:fill-box;transform-origin:center;opacity:1;animation:sLit ${cycle}s ease-in-out infinite both}
    .sring{transform-box:fill-box;transform-origin:center;opacity:1;animation:sRing ${cycle}s ease-in-out infinite both}
    .sblock{opacity:1;animation:sStatIn ${cycle}s ease-in-out infinite both}
    .sb0{animation-delay:.35s}.sb1{animation-delay:.65s}.sb2{animation-delay:.95s}
    ${weekDelayCss}
    ${streakDelayCss}
    @keyframes gPop{
      0%{opacity:0;transform:scale(.3)}
      4%,85%{opacity:1;transform:scale(1)}
      91%,100%{opacity:0;transform:scale(.3)}
    }
    @keyframes sLit{
      0%{opacity:0;transform:scale(.5)}
      3%{opacity:1;transform:scale(1.22)}
      6%,80%{opacity:1;transform:scale(1)}
      88%,100%{opacity:0;transform:scale(.5)}
    }
    @keyframes sRing{
      0%{opacity:0;transform:scale(.6)}
      3%{opacity:1;transform:scale(1.18)}
      7%,80%{opacity:.95;transform:scale(1)}
      88%,100%{opacity:0;transform:scale(.6)}
    }
    @keyframes sStatIn{
      0%{opacity:0;transform:translateX(10px)}
      6%,85%{opacity:1;transform:translateX(0)}
      91%,100%{opacity:0;transform:translateX(6px)}
    }
    @media (prefers-reduced-motion:reduce){
      .gcell,.sfire,.sring,.sblock{animation:none!important;opacity:1!important;transform:none!important}
    }
  `;

  const monthLabelsSvg = [];
  let lastMonth = -1;
  const gridSvg = [];

  for (let wi = 0; wi < weeks.length; wi++) {
    const w = weeks[wi];
    const x = gridX + wi * cell;
    const bucket = Math.min(weekBuckets - 1, Math.floor((wi / Math.max(1, weeks.length)) * weekBuckets));

    if (w.firstDay) {
      const m = Number(w.firstDay.split('-')[1]) - 1;
      if (m !== lastMonth && wi < weeks.length - 1) {
        lastMonth = m;
        monthLabelsSvg.push(
          `<text x="${x}" y="${gridY - 12}" class="f-reg" font-size="11" fill="${theme.secondary}">${months[m]}</text>`,
        );
      }
    }

    for (const day of w.contributionDays) {
      const y = gridY + day.weekday * cell;
      const lvl = levelToIndex(day.contributionLevel, day.contributionCount);
      const fill = theme.squares[lvl];
      const sIdx = longestIndexMap.get(day.date);

      gridSvg.push(
        `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${fill}" class="gcell gw${bucket}"/>`,
      );

      if (sIdx !== undefined) {
        const highlightFill = mode === 'light' ? theme.squares[4] : theme.squares[4];
        const ringColor = mode === 'light' ? theme.squares[3] : '#FFD0CE';
        gridSvg.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${highlightFill}" class="sfire ls${sIdx}"/>`,
        );
        gridSvg.push(
          `<rect x="${(x - 1).toFixed(1)}" y="${(y - 1).toFixed(1)}" width="${sq + 2}" height="${sq + 2}" rx="3.2" fill="none" stroke="${ringColor}" stroke-width="1.3" class="sring ls${sIdx}"/>`,
        );
      }
    }
  }

  const rightX = 916;
  const legendY = gridY + 7 * cell + 28;

  const body = `
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  <rect x="28" y="24" width="12" height="12" rx="2.5" fill="${theme.squares[4]}"/>
  <text x="50" y="35" class="f-bold" font-size="15" letter-spacing="1" fill="${theme.text}">${esc(titleText)}</text>
  ${ghData.isSample ? sampleBadge(rightX - 134, 19, theme) : ''}

  <!-- Month & weekday labels -->
  ${monthLabelsSvg.join('')}
  <text x="${gridX - 10}" y="${gridY + 1 * cell + 9.5}" text-anchor="end" class="f-reg" font-size="10.5" fill="${theme.secondary}">Mon</text>
  <text x="${gridX - 10}" y="${gridY + 3 * cell + 9.5}" text-anchor="end" class="f-reg" font-size="10.5" fill="${theme.secondary}">Wed</text>
  <text x="${gridX - 10}" y="${gridY + 5 * cell + 9.5}" text-anchor="end" class="f-reg" font-size="10.5" fill="${theme.secondary}">Fri</text>

  <!-- 53-week contribution calendar -->
  <g>${gridSvg.join('')}</g>

  <!-- Less..More legend -->
  <g transform="translate(${gridX}, ${legendY})">
    <text x="0" y="10" class="f-reg" font-size="11" fill="${theme.secondary}">Less</text>
    ${theme.squares
      .map(
        (c, i) =>
          `<rect x="${36 + i * 16}" y="0" width="12" height="12" rx="2.5" fill="${c}"/>`,
      )
      .join('')}
    <text x="122" y="10" class="f-reg" font-size="11" fill="${theme.secondary}">More</text>
  </g>

  <!-- Right metrics panel -->
  <line x1="${rightX - 24}" y1="26" x2="${rightX - 24}" y2="${H - 26}" stroke="${theme.border}" stroke-width="1"/>

  <g class="sblock sb0" transform="translate(${rightX}, 34)">
    <text x="0" y="12" class="f-reg" font-size="11.5" fill="${theme.secondary}">Total Contributions</text>
    <text x="0" y="42" class="f-bold" font-size="26" fill="${theme.text}">${esc(totalNum)}</text>
    <text x="0" y="60" class="f-reg" font-size="11" fill="${theme.secondary}">${esc(totalRange)}</text>
  </g>

  <line x1="${rightX}" y1="110" x2="${W - 32}" y2="110" stroke="${theme.border}" stroke-width="1"/>

  <g class="sblock sb1" transform="translate(${rightX}, 122)">
    <text x="0" y="12" class="f-reg" font-size="11.5" fill="${theme.secondary}">Current Streak</text>
    <text x="0" y="40" class="f-bold" font-size="22" fill="${theme.text}">${esc(curNum)}</text>
    <text x="0" y="58" class="f-reg" font-size="11" fill="${theme.secondary}">${esc(curRange)}</text>
  </g>

  <line x1="${rightX}" y1="194" x2="${W - 32}" y2="194" stroke="${theme.border}" stroke-width="1"/>

  <g class="sblock sb2" transform="translate(${rightX}, 206)">
    <rect x="0" y="2" width="10" height="10" rx="2" fill="${theme.squares[4]}"/>
    <text x="18" y="12" class="f-bold" font-size="11.5" fill="${theme.squares[4]}">Longest Streak</text>
    <text x="0" y="40" class="f-bold" font-size="22" fill="${theme.squares[4]}">${esc(longNum)}</text>
    <text x="0" y="58" class="f-reg" font-size="11" fill="${theme.secondary}">${esc(longRange)}</text>
  </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `Contribution Streak - ${config.name}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 7: Projects — Heading card (1280 x 80) + Four half-width cards (630 x 214)
// ---------------------------------------------------------------------------

async function renderProjectsHeadingCard(config, theme, projectCount) {
  const W = 1280;
  const H = 80;
  const titleText = 'PROJECTS';
  const rightText = `${projectCount} featured cards`;

  const regChars = titleText + rightText;
  const boldChars = titleText;
  const fontCss = await buildFontFaceCss(regChars, boldChars);

  const cycle = 11;
  const barSquares = 12;
  const delayCss = Array.from({ length: barSquares }, (_, i) => `.ph${i}{animation-delay:${(i * 0.09).toFixed(2)}s}`).join('');

  const css = `
    ${fontCss}
    .f-reg{font-family:'JetBrains Mono',monospace;font-weight:400}
    .f-bold{font-family:'JetBrains Mono',monospace;font-weight:700}
    .phsq{transform-box:fill-box;transform-origin:center;opacity:1;animation:phPop ${cycle}s ease-in-out infinite both}
    ${delayCss}
    @keyframes phPop{
      0%{opacity:0;transform:scale(.3)}
      6%,84%{opacity:1;transform:scale(1)}
      91%,100%{opacity:0;transform:scale(.3)}
    }
    @media (prefers-reduced-motion:reduce){
      .phsq{animation:none!important;opacity:1!important;transform:none!important}
    }
  `;

  const squaresSvg = Array.from({ length: barSquares }, (_, i) => {
    const shade = theme.squares[1 + (i % 4)];
    return `<rect x="${200 + i * 16}" y="34" width="11" height="11" rx="2.2" fill="${shade}" class="phsq ph${i}"/>`;
  }).join('');

  const body = `
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  <rect x="28" y="32" width="14" height="14" rx="3" fill="${theme.squares[4]}"/>
  <text x="54" y="45" class="f-bold" font-size="17" letter-spacing="1.4" fill="${theme.text}">${esc(titleText)}</text>
  ${squaresSvg}
  <text x="${W - 32}" y="44" text-anchor="end" class="f-reg" font-size="13" fill="${theme.secondary}">${esc(rightText)}</text>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `Projects - ${config.name}`,
    css,
    body,
  });
}

async function renderProjectCard(project, index, theme) {
  const W = 630;
  const H = 214;
  const descLines = wrapText(project.description || 'Repository showcase.', 64, 3);
  const lang = project.language || 'Code';
  const tags = (project.tags ?? []).slice(0, 3);
  const status = project.status || (project.stars > 0 ? `${project.stars} stars` : '');

  const regChars = project.name + descLines.join('') + lang + tags.join('') + status;
  const boldChars = project.name + status;
  const fontCss = await buildFontFaceCss(regChars, boldChars);

  const cycle = 11 + (index % 3); // 11s, 12s, 13s staggered
  const mosaicCols = 5;
  const mosaicRows = 3;
  const rand = mulberry32(900 + index * 37);

  const mosaicRects = [];
  for (let r = 0; r < mosaicRows; r++) {
    for (let c = 0; c < mosaicCols; c++) {
      const lvl = Math.floor(rand() * 5);
      const mx = W - 28 - mosaicCols * 12 + c * 12;
      const my = 22 + r * 12;
      const wIdx = r + c;
      mosaicRects.push(
        `<rect x="${mx}" y="${my}" width="9" height="9" rx="2" fill="${theme.squares[lvl]}" class="pm pm${wIdx}"/>`,
      );
    }
  }

  const delayCss = Array.from({ length: 8 }, (_, i) => `.pm${i}{animation-delay:${(i * 0.08).toFixed(2)}s}`).join('');

  const css = `
    ${fontCss}
    .f-reg{font-family:'JetBrains Mono',monospace;font-weight:400}
    .f-bold{font-family:'JetBrains Mono',monospace;font-weight:700}
    .pm{transform-box:fill-box;transform-origin:center;opacity:1;animation:pmPop ${cycle}s ease-in-out infinite both}
    .pc{opacity:1;animation:pcIn ${cycle}s ease-in-out infinite both}
    .pc1{animation-delay:.2s}.pc2{animation-delay:.4s}.pc3{animation-delay:.6s}
    ${delayCss}
    @keyframes pmPop{
      0%{opacity:0;transform:scale(.3)}
      6%,84%{opacity:1;transform:scale(1)}
      91%,100%{opacity:0;transform:scale(.3)}
    }
    @keyframes pcIn{
      0%{opacity:0;transform:translateY(6px)}
      7%,84%{opacity:1;transform:translateY(0)}
      91%,100%{opacity:0;transform:translateY(4px)}
    }
    @media (prefers-reduced-motion:reduce){
      .pm,.pc{animation:none!important;opacity:1!important;transform:none!important}
    }
  `;

  // Render tags right-aligned along bottom bar
  let tagCursorX = W - 28;
  const tagParts = [];
  for (let i = tags.length - 1; i >= 0; i--) {
    const t = tags[i];
    const tw = Math.max(46, t.length * 7.6 + 18);
    tagCursorX -= tw;
    tagParts.push(
      `<rect x="${tagCursorX.toFixed(1)}" y="162" width="${tw.toFixed(1)}" height="24" rx="5" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>`,
    );
    tagParts.push(
      `<text x="${(tagCursorX + tw / 2).toFixed(1)}" y="178" text-anchor="middle" class="f-reg" font-size="11.5" fill="${theme.secondary}">${esc(t)}</text>`,
    );
    tagCursorX -= 8;
  }

  const statusW = status ? Math.max(60, status.length * 7.8 + 18) : 0;
  const nameMax = status ? 28 : 34;
  const displayName =
    project.name.length > nameMax ? project.name.slice(0, nameMax - 2) + '..' : project.name;

  const body = `
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  <!-- Top left repo square mark + name -->
  <g class="pc pc1">
    <rect x="28" y="26" width="14" height="14" rx="3" fill="${theme.squares[4]}"/>
    <rect x="32" y="30" width="6" height="6" rx="1" fill="${theme.card}"/>
    <text x="52" y="39" class="f-bold" font-size="16.5" fill="${theme.text}">${esc(displayName)}</text>
    ${
      status
        ? `<rect x="${(52 + displayName.length * 10.2 + 12).toFixed(1)}" y="21" width="${statusW.toFixed(1)}" height="22" rx="4" fill="${theme.squares[0]}" stroke="${theme.squares[2]}" stroke-width="1"/>
           <text x="${(52 + displayName.length * 10.2 + 12 + statusW / 2).toFixed(1)}" y="35.5" text-anchor="middle" class="f-bold" font-size="11" fill="${theme.squares[4]}">${esc(status)}</text>`
        : ''
    }
  </g>

  <!-- Corner pixel mosaic -->
  <g>${mosaicRects.join('')}</g>

  <!-- Description -->
  <g class="pc pc2">
    ${descLines
      .map(
        (line, li) =>
          `<text x="28" y="${78 + li * 22}" class="f-reg" font-size="13.5" fill="${theme.secondary}">${esc(line)}</text>`,
      )
      .join('')}
  </g>

  <!-- Bottom divider + language dot + tags -->
  <line x1="28" y1="150" x2="${W - 28}" y2="150" stroke="${theme.border}" stroke-width="1"/>
  <g class="pc pc3">
    <rect x="28" y="168" width="12" height="12" rx="3" fill="${theme.squares[3]}"/>
    <text x="48" y="178.5" class="f-reg" font-size="13" fill="${theme.text}">${esc(lang)}</text>
    ${tagParts.join('')}
  </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `Project: ${project.name}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 8: Link Button (296 x 96)
// ---------------------------------------------------------------------------

async function renderLinkCard(link, index, theme) {
  const W = 296;
  const H = 96;
  const name = link.name;
  const handle = link.handle || link.url.replace(/^https?:\/\/(www\.)?|^mailto:/, '');
  const trimmedHandle = handle.length > 22 ? handle.slice(0, 20) + '..' : handle;

  const regChars = name + trimmedHandle;
  const boldChars = name;
  const fontCss = await buildFontFaceCss(regChars, boldChars);

  const cycle = 10 + (index % 3);
  const iconMarkup = renderIconMarkup(link.icon || link.name, 26, theme.card);

  const css = `
    ${fontCss}
    .f-reg{font-family:'JetBrains Mono',monospace;font-weight:400}
    .f-bold{font-family:'JetBrains Mono',monospace;font-weight:700}
    .lb{transform-box:fill-box;transform-origin:center;opacity:1;animation:lbPop ${cycle}s ease-in-out infinite both}
    .lt{opacity:1;animation:ltIn ${cycle}s ease-in-out infinite both}
    .ld0{animation-delay:${(index * 0.12).toFixed(2)}s}
    .ld1{animation-delay:${(index * 0.12 + 0.18).toFixed(2)}s}
    .ld2{animation-delay:${(index * 0.12 + 0.30).toFixed(2)}s}
    .ld3{animation-delay:${(index * 0.12 + 0.42).toFixed(2)}s}
    @keyframes lbPop{
      0%{opacity:0;transform:scale(.35)}
      6%{opacity:1;transform:scale(1.08)}
      9%,83%{opacity:1;transform:scale(1)}
      91%,100%{opacity:0;transform:scale(.35)}
    }
    @keyframes ltIn{
      0%{opacity:0;transform:translateX(-6px)}
      7%,83%{opacity:1;transform:translateX(0)}
      91%,100%{opacity:0;transform:translateX(-4px)}
    }
    @media (prefers-reduced-motion:reduce){
      .lb,.lt{animation:none!important;opacity:1!important;transform:none!important}
    }
  `;

  const body = `
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  <!-- Accent icon tile -->
  <g class="lb ld0">
    <rect x="18" y="22" width="52" height="52" rx="11" fill="${theme.squares[4]}"/>
    <g transform="translate(31, 35)">${iconMarkup}</g>
  </g>
  <!-- Text -->
  <g class="lt ld1">
    <text x="84" y="45" class="f-bold" font-size="15.5" fill="${theme.text}">${esc(name)}</text>
    <text x="84" y="66" class="f-reg" font-size="11.5" fill="${theme.secondary}">${esc(trimmedHandle)}</text>
  </g>
  <!-- Corner pixel squares -->
  <rect x="${W - 26}" y="16" width="8" height="8" rx="1.8" fill="${theme.squares[3]}" class="lb ld2"/>
  <rect x="${W - 38}" y="16" width="8" height="8" rx="1.8" fill="${theme.squares[1]}" class="lb ld3"/>
  <rect x="${W - 26}" y="28" width="8" height="8" rx="1.8" fill="${theme.squares[2]}" class="lb ld3"/>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${name} - ${trimmedHandle}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 9: Footer — "git push origin main" + bar of squares + "Everything up-to-date"
// ---------------------------------------------------------------------------

async function renderFooterCard(config, theme) {
  const W = 1280;
  const H = 136;
  const cmdText = '$ git push origin main';
  const doneText = 'Everything up-to-date';
  const rightText = `@${config.username}`;

  const regChars = cmdText + doneText + rightText;
  const boldChars = cmdText + doneText;
  const fontCss = await buildFontFaceCss(regChars, boldChars);

  const cycle = 12;
  const barCount = 40;
  const barX = 40;
  const barY = 58;
  const barW = W - 80; // 1200
  const cellStep = barW / barCount; // 30
  const sqW = 22;
  const sqH = 22;

  const delayCss = Array.from({ length: barCount }, (_, i) => {
    const d = (0.35 + i * 0.045).toFixed(2);
    return `.fb${i}{animation-delay:${d}s}`;
  }).join('');

  const css = `
    ${fontCss}
    .f-reg{font-family:'JetBrains Mono',monospace;font-weight:400}
    .f-bold{font-family:'JetBrains Mono',monospace;font-weight:700}
    .fcmd{opacity:1;animation:fCmd ${cycle}s ease-in-out infinite both}
    .fsq{transform-box:fill-box;transform-origin:center;opacity:1;animation:fFill ${cycle}s ease-in-out infinite both}
    .fdone{opacity:1;animation:fDone ${cycle}s ease-in-out infinite both}
    .fcur{opacity:1;animation:fBlink 1s steps(2,end) infinite}
    ${delayCss}
    @keyframes fCmd{
      0%{opacity:0}
      4%,87%{opacity:1}
      93%,100%{opacity:0}
    }
    @keyframes fFill{
      0%{opacity:0;transform:scale(.3)}
      3%,82%{opacity:1;transform:scale(1)}
      90%,100%{opacity:0;transform:scale(.3)}
    }
    @keyframes fDone{
      0%,20%{opacity:0;transform:translateY(5px)}
      26%,86%{opacity:1;transform:translateY(0)}
      93%,100%{opacity:0;transform:translateY(4px)}
    }
    @keyframes fBlink{
      0%,49%{opacity:1}
      50%,100%{opacity:0}
    }
    @media (prefers-reduced-motion:reduce){
      .fcmd,.fsq,.fdone,.fcur{animation:none!important;opacity:1!important;transform:none!important}
    }
  `;

  const barRects = [];
  for (let i = 0; i < barCount; i++) {
    const x = (barX + i * cellStep + (cellStep - sqW) / 2).toFixed(1);
    const shadeIdx = 1 + Math.min(3, Math.floor((i / (barCount - 1)) * 3.99));
    barRects.push(
      `<rect x="${x}" y="${barY}" width="${sqW}" height="${sqH}" rx="4" fill="${theme.squares[0]}"/>`,
    );
    barRects.push(
      `<rect x="${x}" y="${barY}" width="${sqW}" height="${sqH}" rx="4" fill="${theme.squares[shadeIdx]}" class="fsq fb${i}"/>`,
    );
  }

  const body = `
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
  <g class="fcmd">
    <text x="40" y="38" class="f-bold" font-size="14.5" fill="${theme.text}">${esc(cmdText)}</text>
    <rect x="242" y="25" width="9" height="15" rx="1.5" fill="${theme.squares[4]}" class="fcur"/>
    <text x="${W - 40}" y="38" text-anchor="end" class="f-reg" font-size="12.5" fill="${theme.secondary}">${esc(rightText)}</text>
  </g>
  <g>${barRects.join('')}</g>
  <g class="fdone">
    <rect x="40" y="99" width="12" height="12" rx="2.5" fill="${theme.squares[4]}"/>
    <path d="M43 105l2 2 4-4" fill="none" stroke="${theme.card}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="60" y="109.5" class="f-bold" font-size="13.5" fill="${theme.squares[4]}">${esc(doneText)}</text>
  </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `Footer - ${cmdText} - ${doneText}`,
    css,
    body,
  });
}

// ---------------------------------------------------------------------------
// README.md Generator
// ---------------------------------------------------------------------------

function pictureTag({ base, alt, width }) {
  return `<picture>
    <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${base}-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="profile/cards/${base}-light.svg" />
    <img alt="${esc(alt)}" src="profile/cards/${base}-light.svg" width="${width}" />
  </picture>`;
}

function buildReadme(config, projects, linkCards) {
  const projectPairs = [];
  for (let i = 0; i < projects.length; i += 2) {
    const pair = projects.slice(i, i + 2);
    const anchors = pair
      .map((p, offset) => {
        const num = i + offset + 1;
        return `<a href="${esc(p.url || `https://github.com/${config.username}`)}">${pictureTag({
          base: `project-${num}`,
          alt: `Project: ${p.name} - ${p.description}`,
          width: '49%',
        })}</a>`;
      })
      .join('\n  ');
    projectPairs.push(`<p align="center">\n  ${anchors}\n</p>`);
  }

  const linkAnchors = linkCards
    .map(
      (l) =>
        `<a href="${esc(l.url)}">${pictureTag({
          base: l.base,
          alt: `${l.name}: ${l.handle || l.url}`,
          width: '23%',
        })}</a>`,
    )
    .join('\n  ');

  return `<!-- Auto-generated by profile/render.mjs. Edit profile/config.json instead. -->

<p align="center">
  ${pictureTag({
    base: 'header',
    alt: `${config.name} - ${config.role}, ${config.location}`,
    width: '100%',
  })}
</p>

<p align="center">
  ${pictureTag({
    base: 'about',
    alt: `About ${config.name} as a git commit log`,
    width: '100%',
  })}
</p>

<p align="center">
  ${pictureTag({
    base: 'stack',
    alt: `${config.name} technology stack`,
    width: '100%',
  })}
</p>

<p align="center">
  ${pictureTag({
    base: 'stats',
    alt: `${config.name} GitHub stats on a log scale`,
    width: '49%',
  })}
  ${pictureTag({
    base: 'languages',
    alt: `${config.name} top languages 10x10 grid`,
    width: '49%',
  })}
</p>

<p align="center">
  ${pictureTag({
    base: 'streak',
    alt: `${config.name} full-year contribution graph and streaks`,
    width: '100%',
  })}
</p>

<p align="center">
  ${pictureTag({
    base: 'projects-heading',
    alt: `Projects by ${config.name}`,
    width: '100%',
  })}
</p>

${projectPairs.join('\n\n')}

<p align="center">
  ${linkAnchors}
</p>

<p align="center">
  ${pictureTag({
    base: 'footer',
    alt: `git push origin main - Everything up-to-date`,
    width: '100%',
  })}
</p>
`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function loadGitHubData(username) {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...parsed, isSample: false };
  } catch {
    return buildSampleGitHubData(username);
  }
}

function resolveProjects(config, ghData) {
  if (Array.isArray(config.projects) && config.projects.length > 0) {
    return config.projects.slice(0, 4);
  }
  const fetched = (ghData.repositories ?? [])
    .filter((r) => r.name.toLowerCase() !== config.username.toLowerCase())
    .slice(0, 4);
  const result = fetched.map((r) => ({
    name: r.name,
    description: r.description || 'Public GitHub repository.',
    language: r.language || 'Code',
    tags: r.tags?.length ? r.tags : ['github'],
    url: r.url,
    stars: r.stars,
  }));
  while (result.length < 4) {
    result.push({
      name: `upcoming-project-${result.length + 1}`,
      description: 'More repositories coming soon - edit profile/config.json to feature projects.',
      language: 'Upcoming',
      tags: ['wip', 'github'],
      url: `https://github.com/${config.username}?tab=repositories`,
      status: 'Planned',
    });
  }
  return result;
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const ghData = await loadGitHubData(config.username);
  const portraitGrid = await loadPortraitLevels(config.avatar);
  const projects = resolveProjects(config, ghData);
  const links = config.links ?? [];

  await fs.mkdir(CARDS_DIR, { recursive: true });
  // Remove stale SVGs so removed links/cards don't linger
  const existing = await fs.readdir(CARDS_DIR);
  await Promise.all(
    existing
      .filter((f) => f.endsWith('.svg'))
      .map((f) => fs.unlink(path.join(CARDS_DIR, f))),
  );

  const linkCards = links.map((l, idx) => ({
    ...l,
    base: `link-${idx + 1}-${slugify(l.name)}`,
  }));

  const modes = ['light', 'dark'];
  let written = 0;

  for (const mode of modes) {
    const theme = config.theme[mode];
    const outputs = [
      ['header', await renderHeaderCard(config, theme, mode, portraitGrid)],
      ['about', await renderAboutCard(config, theme)],
      ['stack', await renderStackCard(config, theme)],
      ['stats', await renderStatsCard(config, theme, ghData)],
      ['languages', await renderLanguagesCard(config, theme, mode, ghData)],
      ['streak', await renderStreakCard(config, theme, mode, ghData)],
      ['projects-heading', await renderProjectsHeadingCard(config, theme, projects.length)],
      ['footer', await renderFooterCard(config, theme)],
    ];

    for (let i = 0; i < projects.length; i++) {
      outputs.push([`project-${i + 1}`, await renderProjectCard(projects[i], i, theme)]);
    }

    for (let i = 0; i < linkCards.length; i++) {
      outputs.push([linkCards[i].base, await renderLinkCard(linkCards[i], i, theme)]);
    }

    for (const [base, svg] of outputs) {
      const filePath = path.join(CARDS_DIR, `${base}-${mode}.svg`);
      await fs.writeFile(filePath, svg, 'utf8');
      written += 1;
    }
  }

  const readme = buildReadme(config, projects, linkCards);
  await fs.writeFile(README_PATH, readme, 'utf8');

  console.log(
    `Rendered ${written} SVG cards into profile/cards/ (${ghData.isSample ? 'sample data' : 'live GitHub data'}) and wrote README.md.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
