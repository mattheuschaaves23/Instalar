#!/usr/bin/env node
// Paleta da marca InstalarPro (brandbook v3.0, dez/2026): preto, ouro, prata e off-white.
// O painel acumulou azuis e azul-petroleo por tela. Este script troca cada cor azulada do CSS
// por uma cor da familia dourada (ou um neutro quente, se a original era um cinza azulado)
// com a MESMA luminancia relativa (WCAG). Assim todo contraste texto/fundo continua igual ao
// de antes: muda o tom, nao a legibilidade.
//
// Uso:  node scripts/brandPalette.mjs           (lista o que mudaria)
//       node scripts/brandPalette.mjs --write   (grava)
// O teste src/utils/brandPalette.test.js falha se uma cor azulada voltar ao CSS.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HUE_MIN = 170; // azul-petroleo
const HUE_MAX = 250; // azul / anil
const MIN_CHROMA = 2 / 255; // abaixo disso e cinza puro (era 6: os fundos #f6f8f9 e #f8fafb do painel escapavam e seguiam frios)
const GOLD_HUE = 40; // #C9A254
const MAX_GOLD_CHROMA = 0.5;
const NEUTRAL_CHROMA_LIMIT = 0.18;
const MAX_NEUTRAL_CHROMA = 0.05;

// Telas fora da base do Dia 1: o editor do PDF mostra as cores reais dos modelos de PDF.
export const BRAND_PALETTE_EXCLUDED = [
  'components/PdfBranding/PdfBranding.css',
  'components/Dashboard/ChartColors.css', // séries dos gráficos, restritas ao tema claro
];
export const BRAND_PALETTE_EXTRA_FILES = ['utils/sitePreferences.jsx'];

const channelToLinear = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function relativeLuminance([r, g, b]) {
  return 0.2126 * channelToLinear(r / 255) + 0.7152 * channelToLinear(g / 255) + 0.0722 * channelToLinear(b / 255);
}

function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r1, g1, b1] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return [r1 + m, g1 + m, b1 + m].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
}

export function hueAndChroma([r, g, b]) {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const chroma = max - min;
  if (chroma === 0) return { hue: 0, chroma: 0 };
  let hue;
  if (max === rn) hue = 60 * (((gn - bn) / chroma) % 6);
  else if (max === gn) hue = 60 * ((bn - rn) / chroma + 2);
  else hue = 60 * ((rn - gn) / chroma + 4);
  return { hue: (hue + 360) % 360, chroma };
}

export function isBluish(rgb) {
  const { hue, chroma } = hueAndChroma(rgb);
  return chroma >= MIN_CHROMA && hue >= HUE_MIN && hue <= HUE_MAX;
}

// Cor dourada (ou neutro quente) com a mesma luminancia relativa da original.
export function toBrandColor(rgb) {
  if (!isBluish(rgb)) return rgb;
  const { chroma } = hueAndChroma(rgb);
  const targetChroma = chroma < NEUTRAL_CHROMA_LIMIT
    ? Math.min(chroma * 0.6, MAX_NEUTRAL_CHROMA)
    : Math.min(chroma, MAX_GOLD_CHROMA);
  const target = relativeLuminance(rgb);
  const candidate = (l) => {
    const room = 1 - Math.abs(2 * l - 1);
    return hslToRgb(GOLD_HUE, room > 0 ? Math.min(1, targetChroma / room) : 0, l);
  };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (relativeLuminance(candidate(mid)) < target) lo = mid; else hi = mid;
  }
  return candidate((lo + hi) / 2);
}

const toHex = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const COLOR = /#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*([,)])/g;
// Trio solto em variavel ("--site-accent-rgb: 49, 151, 170;"), usado depois em rgba(var(--x), a).
// O Dia 1 nao enxergava este formato e o azul-petroleo seguia vivo no menu e na barra inferior.
const TRIPLET = /(--[\w-]+\s*:\s*)(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(\s*(?:!important\s*)?;)/g;

export function findBluishColors(text) {
  const found = [];
  for (const match of text.matchAll(COLOR)) {
    const rgb = parseColor(match);
    if (rgb && isBluish(rgb)) found.push({ color: match[0], index: match.index });
  }
  for (const match of text.matchAll(TRIPLET)) {
    if (isBluish([match[2], match[3], match[4]].map(Number))) found.push({ color: match[0], index: match.index });
  }
  return found;
}

function parseColor(match) {
  if (match[1]) {
    const hex = match[1].length === 3 ? match[1].split('').map((c) => c + c).join('') : match[1];
    return [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  }
  return [match[2], match[3], match[4]].map(Number);
}

export function convertText(text) {
  return text.replace(COLOR, (...match) => {
    const rgb = parseColor(match);
    if (!rgb || !isBluish(rgb)) return match[0];
    const next = toBrandColor(rgb);
    return match[1] ? toHex(next) : `${match[0].startsWith('rgba') ? 'rgba' : 'rgb'}(${next.join(', ')}${match[5]}`;
  }).replace(TRIPLET, (whole, head, r, g, b, tail) => {
    const rgb = [r, g, b].map(Number);
    return isBluish(rgb) ? `${head}${toBrandColor(rgb).join(', ')}${tail}` : whole;
  });
}

export function brandPaletteFiles(srcDir) {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.css')) files.push(full);
    }
  };
  walk(srcDir);
  const rel = (f) => path.relative(srcDir, f).split(path.sep).join('/');
  return [...files, ...BRAND_PALETTE_EXTRA_FILES.map((f) => path.join(srcDir, f))]
    .filter((f) => !BRAND_PALETTE_EXCLUDED.includes(rel(f)))
    .sort();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
  const write = process.argv.includes('--write');
  let total = 0;
  for (const file of brandPaletteFiles(srcDir)) {
    const before = fs.readFileSync(file, 'utf8');
    const count = findBluishColors(before).length;
    if (!count) continue;
    total += count;
    console.log(`${path.relative(srcDir, file)}: ${count}`);
    if (write) fs.writeFileSync(file, convertText(before));
  }
  console.log(write ? `${total} cores trocadas.` : `${total} cores azuladas (rode com --write para trocar).`);
}
