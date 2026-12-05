// Base visual da marca (brandbook InstalarPro v3.0, dez/2026): paleta preto e dourado, fontes
// Playfair Display (titulos) e Inter (interface) e o nome InstalarPro. O painel tinha azul e
// azul-petroleo por tela, fontes pedidas e nao carregadas (Poppins, Manrope, Cormorant) e o nome
// antigo "InstalaPro" no aparelho. Estes testes seguram a base quando telas novas chegarem.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  brandPaletteFiles,
  convertText,
  findBluishColors,
  hueAndChroma,
  relativeLuminance,
  toBrandColor,
} from '../../scripts/brandPalette.mjs';

const SRC = path.resolve(__dirname, '..');
const FRONTEND = path.resolve(SRC, '..');
const read = (file) => fs.readFileSync(path.resolve(FRONTEND, file), 'utf8');

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function sourceFiles(dir, pattern) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full, pattern);
    return pattern.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : [];
  });
}

describe('paleta da marca', () => {
  it('nenhuma cor azul ou azul-petroleo no CSS do app (rode scripts/brandPalette.mjs --write)', () => {
    const offenders = [];
    for (const file of brandPaletteFiles(SRC)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const { color, index } of findBluishColors(text)) {
        offenders.push(`${path.relative(SRC, file)}:${lineOf(text, index)} ${color}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('enxerga o trio RGB solto de variavel (--site-accent-rgb: 49, 151, 170;), que pintava menu e barra inferior de azul', () => {
    const css = '.x {\n  --site-accent-rgb: 49, 151, 170;\n  --site-panel-rgb: 255, 255, 255;\n}';
    expect(findBluishColors(css).map((item) => item.color)).toEqual(['--site-accent-rgb: 49, 151, 170;']);
    const fixed = convertText(css);
    expect(findBluishColors(fixed)).toEqual([]);
    expect(fixed).toContain('--site-panel-rgb: 255, 255, 255;');
  });

  it.each([
    ['#3197aa', 'azul-petroleo do painel'],
    ['#0868b7', 'azul do botao do Inicio'],
    ['#25333c', 'texto cinza azulado'],
    ['#75b4ff', 'destaque do modo escuro'],
  ])('troca %s (%s) por dourado ou neutro quente com o mesmo contraste', (hex) => {
    const rgb = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    const next = toBrandColor(rgb);
    const { hue } = hueAndChroma(next);
    expect(hue).toBeGreaterThanOrEqual(30);
    expect(hue).toBeLessThanOrEqual(50);
    const before = relativeLuminance(rgb);
    expect(Math.abs(relativeLuminance(next) - before) / before).toBeLessThan(0.03);
  });

  it('variaveis principais usam o ouro e o fundo off-white do manual', () => {
    const css = read('src/index.css');
    const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
    expect(root).toMatch(/--site-accent:\s*#c9a254;/i);
    expect(root).toMatch(/--site-bg:\s*#f7f5f0;/i);
    const prefs = read('src/utils/sitePreferences.jsx');
    expect(prefs).toMatch(/accentColor:\s*'#c9a254'/i);
  });
});

describe('fontes da marca', () => {
  const css = sourceFiles(SRC, /\.css$/);

  it('carrega Playfair Display e Inter', () => {
    const imports = read('src/index.css').split('\n').filter((line) => line.startsWith('@import url('));
    expect(imports.join('\n')).toContain('family=Playfair+Display');
    expect(imports.join('\n')).toContain('family=Inter');
  });

  it('nenhuma fonte fora do manual (Fraunces, Public Sans, Poppins, Manrope, Cormorant)', () => {
    const offenders = [];
    for (const file of [...css, path.join(FRONTEND, 'index.html')]) {
      fs.readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        if (/Fraunces|Public[ +]Sans|Poppins|Manrope|Cormorant/.test(line)) {
          offenders.push(`${path.relative(FRONTEND, file)}:${index + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});

describe('nome InstalarPro', () => {
  // O nome antigo so fica onde trocar quebraria algo ja publicado: o arquivo do APK nas releases.
  const allowed = [/InstalaPro-Instaladores\.apk/];

  it('nenhum texto da interface, do aparelho ou da loja escreve "InstalaPro"', () => {
    const files = [
      ...sourceFiles(SRC, /\.(jsx?|css)$/),
      'index.html',
      'public/manifest.webmanifest',
      'capacitor.config.json',
      'android/app/src/main/res/values/strings.xml',
      'ios/App/App/Info.plist',
    ].map((file) => path.resolve(FRONTEND, file));
    const offenders = [];
    for (const file of files) {
      fs.readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        const clean = allowed.reduce((text, pattern) => text.replace(pattern, ''), line);
        if (/InstalaPro/.test(clean)) offenders.push(`${path.relative(FRONTEND, file)}:${index + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it('o logo antigo "InstalaPro" saiu da pasta publica', () => {
    const brand = fs.readdirSync(path.join(FRONTEND, 'public/brand'));
    expect(brand.filter((name) => /^instala(pro|r)-(logo|icon|mark)/.test(name))).toEqual([]);
  });
});
