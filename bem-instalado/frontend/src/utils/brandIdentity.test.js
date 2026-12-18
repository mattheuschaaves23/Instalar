// Identidade preto/dourado na vitrine e no painel, fontes e nome da marca.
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

function sourceFiles(dir, pattern) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full, pattern);
    return pattern.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : [];
  });
}

describe('paleta da marca', () => {
  it('não deixa azul na base da interface; a arte dos modelos de PDF é independente', () => {
    const azul = brandPaletteFiles(SRC).flatMap((file) =>
      findBluishColors(fs.readFileSync(file, 'utf8')).map(({ color }) => `${path.relative(SRC, file)}: ${color}`)
    );
    expect(azul).toEqual([]);
  });

  it('restringe as cores dos gráficos às séries do Início no tema claro', () => {
    const chart = read('src/components/Dashboard/ChartColors.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = chart.split('}').map((rule) => rule.trim()).filter(Boolean);
    expect(rules).toHaveLength(2);
    for (const rule of rules) {
      expect(rule).toMatch(/^html\[data-site-theme='light'\] \.ini-pagina \.do-(sales-chart|proposals)\s*\{(\s*--do-[a-z-]+: #[a-f0-9]{3,6};)+$/);
    }
  });
  it('o editor de PDF usa as cores do tema na moldura escura, inclusive no botão principal', () => {
    const editor = read('src/components/PdfBranding/PdfBranding.css');
    const skin = editor.match(/html:root body \.quote-studio\s*\{([^}]+)\}/)?.[1] || '';
    expect(skin).toContain('--studio-desk: var(--rd-tag-bg)');
    expect(skin).toContain('--studio-action: var(--rd-accent)');
    expect(skin).toContain('--studio-action-hover: var(--rd-accent-hover)');
    expect(skin).toContain('--studio-on-action: var(--rd-on-accent)');
  });
  it('mantém as cores da vitrine próprias e com contraste de leitura', () => {
    const css = read('src/components/Public/ClientLanding.css');
    const block = css.match(/\.lp6-page \{([^}]+)\}/)?.[1] || '';
    const token = (name) => block.match(new RegExp(`--lp6-${name}:\\s*#([0-9a-f]{6});`, 'i'))?.[1];
    expect(token('black')).toBe('050505');
    expect(token('gold')).toBe('cda349');
    const luminance = (name) => relativeLuminance(token(name).match(/../g).map((part) => parseInt(part, 16)));
    expect((luminance('text') + .05) / (luminance('black') + .05)).toBeGreaterThan(4.5);
    expect((luminance('gold') + .05) / (luminance('black') + .05)).toBeGreaterThan(4.5);
  });

  it('desenha as quatro bordas do checkbox com contraste no claro e no escuro', () => {
    const css = read('src/index.css');
    const checkbox = css.match(/^input\[type='checkbox'\] \{([^}]+)\}/m)?.[1] ?? '';
    const color = (value) => relativeLuminance(value.match(/../g).map((pair) => parseInt(pair, 16)));
    const contrast = (a, b) => (Math.max(color(a), color(b)) + .05) / (Math.min(color(a), color(b)) + .05);
    const lightBorder = checkbox.match(/border: 1px solid var\(--dark-ui-control, #([\da-f]{6})\);/i)?.[1];
    const lightFill = checkbox.match(/background-color: var\(--dark-ui-surface, #([\da-f]{6})\);/i)?.[1];
    const darkBorder = css.match(/--dark-ui-control: #([\da-f]{6});/i)?.[1];
    const darkFill = css.match(/--dark-ui-surface: #([\da-f]{6});/i)?.[1];
    expect(checkbox).toMatch(/appearance: none;/);
    expect(checkbox).not.toMatch(/border-(?:top|right|bottom|left):/);
    expect(contrast(lightBorder, lightFill)).toBeGreaterThanOrEqual(3);
    expect(contrast(darkBorder, darkFill)).toBeGreaterThanOrEqual(3);
    expect(css).toMatch(/@media \(forced-colors: active\) \{\s*input\[type='checkbox'\][^{]+\{\s*appearance: auto;/);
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
