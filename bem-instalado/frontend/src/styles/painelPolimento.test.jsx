// Dias 3 a 5 do polimento visual: painel do instalador (navegacao, Inicio, notificacoes, listas,
// formularios, estados). Seguram o que a revisao visual limpou, para tela nova nao trazer de volta.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router';
import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';

const fixtures = vi.hoisted(() => ({ subscription: {} }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ logout: vi.fn(), user: { name: 'Conta fictícia', account_type: 'installer' } }) }));
vi.mock('../contexts/SubscriptionContext', () => ({ useSubscription: () => fixtures.subscription }));
vi.mock('../services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }));
vi.mock('../components/Layout/panelBadgeCounts', () => ({ formatPanelBadgeCount: String, getPanelBadgeValue: () => null, usePanelBadgeCounts: () => ({}), notifyPanelBadgeCountsChanged: vi.fn(), PANEL_BADGE_REFRESH_EVENT: 'panel-badge-refresh' }));
vi.mock('../components/Subscription/PlanUsage', () => ({ default: () => null, ProFeatureNotice: () => null }));

import { SidebarContent } from '../components/Layout/InstallerPanelShell';
import Layout from '../components/Layout/Layout';

const SRC = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.resolve(SRC, file), 'utf8');
const painelCss = read('styles/painel.css');
const painel = postcss.parse(painelCss);
const render = (element, at = '/') => renderToStaticMarkup(<MemoryRouter initialEntries={[at]}>{element}</MemoryRouter>);

// Declaracoes de todas as regras cujo seletor casa com o padrao (fora de @media quando topo=true).
function decls(pattern, prop, { topo = false } = {}) {
  const found = [];
  painel.walkRules((rule) => {
    if (!pattern.test(rule.selector)) return;
    if (topo && rule.parent.type !== 'root') return;
    rule.walkDecls(prop, (decl) => found.push(decl.value));
  });
  return found;
}

beforeEach(() => {
  fixtures.subscription = { isPro: false, loading: false, subscription: { plan: 'free' }, planAccess: { limits: {} }, refreshSubscription: vi.fn(async () => null) };
});

describe('base do painel (painel.css)', () => {
  it('e carregado depois da base da marca e das telas de entrada', () => {
    const entry = read('index.jsx');
    const order = ['./index.css', './styles/marca.css', './styles/entrada.css', './styles/painel.css'].map((file) => entry.indexOf(`import '${file}'`));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('nao cria um segundo sistema: cores vem dos tokens (so branco, preto e o ouro da marca em rgba)', () => {
    const literals = painelCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("data:[^"]*"\)/g, '').match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) || [];
    const allowed = /^(#fff(fff)?|#fbfaf7|#e3dfd6|#cfc9bc|#5a564f|rgba\((0, 0, 0|20, 20, 20|255, 255, 255|14, 13, 10|201, 162, 84|213, 170, 85), [\d.]+\))$/i;
    expect(literals.filter((color) => !allowed.test(color))).toEqual([]);
  });

  it('sem degrade, sem emoji e sem fonte fora da base', () => {
    expect(painelCss).not.toMatch(/gradient\(/);
    expect(painelCss).not.toMatch(/\p{Extended_Pictographic}/u);
    const fonts = [];
    painel.walkDecls('font-family', (decl) => fonts.push(decl.value));
    expect(fonts.filter((font) => !/^var\(--fonte-(ui|titulo)\)$/.test(font))).toEqual([]);
  });
});

describe('Dia 3: navegacao do painel', () => {
  const shell = () => render(
    <Routes><Route element={<Layout />}><Route element={<p>conteudo</p>} path="/agenda" /></Route></Routes>,
    '/agenda',
  );

  it('a lupa do cabecalho do celular diz para onde leva (Clientes), nao "Abrir clientes" com icone de busca', () => {
    const markup = shell();
    expect(markup).toContain('aria-label="Buscar clientes"');
    expect(markup).not.toContain('aria-label="Abrir clientes"');
  });

  it('recolher o menu usa icone de traco, nao os caracteres < e >', () => {
    for (const collapsed of [false, true]) {
      const markup = render(<SidebarContent allowCollapse collapsed={collapsed} initials="CF" userName="Conta fictícia" />);
      const button = markup.match(/<button aria-label="(?:Recolher|Expandir) menu"[^>]*>(.*?)<\/button>/)[1];
      expect(button).toContain('<svg');
      expect(button.replace(/<[^>]+>/g, '').trim()).toBe('');
    }
  });

  it('barra inferior: sem a sombra preta pesada, rotulo legivel e aba ativa marcada sem caixa azulada', () => {
    const shadows = decls(/\.ref-panel-bottom-nav$/, 'box-shadow');
    expect(shadows.length).toBeGreaterThan(0);
    for (const shadow of shadows) expect(shadow).not.toMatch(/44px|0\.5\)/);
    const sizes = decls(/\.ref-panel-bottom-tab span$/, 'font-size').map((value) => Number.parseFloat(value));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(0.625); // 10 px; eram 9,28 px
    expect(decls(/\.ref-panel-bottom-tab$/, 'background').join(' ')).toMatch(/transparent/);
    expect(decls(/\.ref-panel-bottom-tab\.is-active::after$/, 'background').join(' ')).toContain('var(--ip-ouro)');
  });

  it('controles do cabecalho e itens do menu respeitam o toque minimo', () => {
    expect(decls(/\.ref-panel-nav-link$/, 'min-height')).toContain('var(--toque-minimo)');
    expect(decls(/\.ref-panel-mobile-header > button/, 'height')).toContain('var(--toque-minimo)');
    expect(decls(/\.ref-panel-brand > button$/, 'height')).toContain('var(--toque-minimo)');
  });

  it('Inicio: sem cartao em volta dos cartoes e numero do indicador maior que o rotulo', () => {
    expect(decls(/\.dashboard-overview$/, 'background').join(' ')).toMatch(/transparent/);
    expect(decls(/\.dashboard-overview$/, 'padding').join(' ')).toMatch(/^0/);
    const number = Number.parseFloat(decls(/\.do-kpi strong$/, 'font-size', { topo: true })[0]);
    expect(number).toBeGreaterThanOrEqual(1.25);
    expect(decls(/\.do-kpi span$/, 'font-size', { topo: true })[0]).toContain('var(--texto-micro)');
  });

  it('titulo de pagina num padrao so (tamanho da base) em todas as telas do painel', () => {
    let rule;
    painel.walkRules((candidate) => { if (/\.notifications-heading,[\s\S]*\) h1$/.test(candidate.selector)) rule = candidate; });
    expect(rule).toBeTruthy();
    for (const screen of ['.do-header', '.clients-directory-head', '.agenda-board-header', '.opp-heading', '.budget-list-heading', '.subscription-v3-hero-copy', '.profile-owner-heading']) {
      expect(rule.selector).toContain(screen);
    }
    const size = rule.nodes.find((node) => node.prop === 'font-size');
    expect(size.value).toContain('var(--texto-h2)');
  });

  it('notificacoes: acao principal em ouro com texto preto (era marrom com texto branco)', () => {
    expect(decls(/\.notifications-inbox$/, '--notice-accent')).toEqual(['var(--ip-ouro)']);
    expect(decls(/\.notifications-inbox$/, '--notice-on-accent')).toEqual(['var(--ip-preto)']);
  });
});

describe('Dia 4: orcamento, clientes, agenda e oportunidades', () => {
  // Regras dentro de @media cuja condicao casa com o padrao.
  function mediaDecls(media, selector, prop) {
    const found = [];
    painel.walkAtRules('media', (at) => {
      if (!media.test(at.params)) return;
      at.walkRules((rule) => { if (selector.test(rule.selector)) rule.walkDecls(prop, (decl) => found.push(decl.value)); });
    });
    return found;
  }

  it.each([
    ['.clients-directory', ['--cd-surface', '--cd-line', '--cd-ink', '--cd-muted']],
    ['.agenda-board', ['--ab-card', '--ab-line', '--ab-ink', '--ab-muted']],
    ['.opp-workspace', ['--opp-surface', '--opp-line', '--opp-ink', '--opp-muted']],
    [':is(.quote-wizard, .quote-client-modal)', ['--quote-surface', '--quote-border', '--quote-ink', '--quote-muted']],
  ])('%s usa os tokens do painel em vez de uma tabela de cores propria', (screen, props) => {
    const rule = painel.nodes.find((node) => node.type === 'rule' && node.selector === `html:root body ${screen}`);
    expect(rule).toBeTruthy();
    for (const prop of props) {
      const decl = rule.nodes.find((node) => node.prop === prop);
      expect(decl?.value).toMatch(/^var\(--pn-[a-z-]+\)$/);
    }
  });

  it('Clientes e Agenda sem o bloco bege em volta da pagina (cartao dentro de cartao)', () => {
    expect(decls(/:is\(\.clients-directory, \.agenda-board, \.product-board\)$/, 'background').join(' ')).toMatch(/transparent/);
    expect(decls(/\.clients-directory-content$/, 'padding').join(' ')).toMatch(/^0/);
  });

  it('acao principal de todas as telas e a mesma pilula dourada com texto preto', () => {
    let rule;
    painel.walkRules((candidate) => { if (/\.clients-directory-primary,[\s\S]*\.budget-list-button\.is-primary\s*\)$/.test(candidate.selector)) rule = candidate; });
    expect(rule).toBeTruthy();
    for (const screen of ['.agenda-board-primary', '.opp-primary', '.quote-button--primary', '.quote-client-button--primary']) expect(rule.selector).toContain(screen);
    const value = (prop) => rule.nodes.find((node) => node.prop === prop)?.value || '';
    expect(value('background')).toContain('var(--ip-ouro)');
    expect(value('color')).toContain('var(--ip-preto)');
    expect(value('border-radius')).toContain('var(--raio-pilula)');
    expect(value('min-height')).toBe('var(--toque-minimo)');
  });

  it('formulario de orcamento: rodape com a acao principal preso ao pe da tela no celular, sem cobrir o conteudo', () => {
    expect(mediaDecls(/max-width: 820px/, /\.quote-footer:not\(\.quote-footer--inside\)$/, 'position')).toEqual(['fixed']);
    expect(mediaDecls(/max-width: 820px/, /\.quote-wizard-form:has\(\.quote-footer:not\(\.quote-footer--inside\)\)$/, 'padding-bottom').join(' ')).toMatch(/72px/);
    expect(mediaDecls(/max-width: 820px/, /\.quote-footer \.quote-button--primary$/, 'flex').join(' ')).toMatch(/^1 1/);
  });

  it('formulario de orcamento: campos na altura da base e titulos de bloco num tamanho so', () => {
    expect(decls(/\.quote-workspace :is\(input/, 'height').join(' ')).toContain('var(--altura-campo)');
    expect(decls(/\.quote-wizard \.quote-card h2$/, 'font-size').join(' ')).toContain('var(--texto-corpo)');
    expect(decls(/\.quote-wizard \.quote-heading h1$/, 'font-size').join(' ')).toContain('var(--texto-h2)');
  });

  it('etiqueta de cadastro do cliente tem cor de estado e texto (aviso e sucesso da base)', () => {
    expect(decls(/\.clients-directory-status$/, 'color', { topo: true }).join(' ')).toContain('var(--ip-aviso)');
    expect(decls(/\.clients-directory-status\[data-status='complete'\]$/, 'color', { topo: true }).join(' ')).toContain('var(--ip-sucesso)');
  });
});

describe('Dia 5: estados, perfil, assinatura e vitrine', () => {
  // A lista de orcamentos saiu daqui em 07/12/2026: passou para o padrao tl-estado (styles/telasRefeitas.test.jsx).
  const telas = [
    ['components/Clients/Clients.jsx', 3],
    ['components/Agenda/Agenda.jsx', 3],
    ['components/Notifications/Notifications.jsx', 3],
    ['components/Products/Products.jsx', 2],
  ];

  it.each(telas)('%s marca vazio, erro e carregando com o padrao painel-estado', (file, minimo) => {
    const source = read(file);
    const marcados = source.match(/painel-estado" data-estado="(vazio|erro|carregando)"/g) || [];
    expect(marcados.length).toBeGreaterThanOrEqual(minimo);
    expect(source).toMatch(/data-estado="carregando"/);
    expect(source).toMatch(/data-estado="vazio" data-icone="[a-z]+"/);
    // Nenhum estado fica sem dizer qual e (sem data-estado o icone cai no generico).
    expect(source).not.toMatch(/painel-estado"(?! data-estado=)/);
  });

  it('o padrao dos estados tem icone num disco, texto centrado e a proxima acao em pilula de 44 px', () => {
    const value = (selector, prop) => decls(selector, prop).join(' ');
    expect(value(/body \.painel-estado$/, 'text-align')).toBe('center');
    expect(value(/body \.painel-estado::after$/, 'mask')).toContain('var(--pe-icone)');
    expect(value(/body \.painel-estado::before$/, 'background')).toContain('var(--pn-realce-suave)');
    expect(value(/\.painel-estado :is\(button, a\)$/, 'min-height')).toContain('var(--toque-minimo)');
    expect(value(/\.painel-estado :is\(button, a\)$/, 'border-radius')).toContain('var(--raio-pilula)');
    expect(value(/\.painel-estado\[data-estado='erro'\]::after$/, 'background')).toContain('var(--ip-erro)');
    for (const icone of ['orcamento', 'cliente', 'agenda', 'produto', 'sino']) {
      expect(value(new RegExp(`\\.painel-estado\\[data-icone='${icone}'\\]$`), '--pe-icone')).toMatch(/^url\("data:image\/svg\+xml/);
    }
  });

  it('carregando gira, e para quando o aparelho pede menos movimento', () => {
    expect(decls(/\.painel-estado\[data-estado='carregando'\]::after$/, 'animation', { topo: true }).join(' ')).toContain('painel-estado-gira');
    let parado = '';
    painel.walkAtRules('media', (at) => {
      if (/prefers-reduced-motion/.test(at.params)) at.walkDecls('animation', (decl) => { parado += decl.value; });
    });
    expect(parado).toBe('none');
  });

  it('lista de orcamentos sem fundo de pagina proprio e com as cores do painel', () => {
    expect(read('components/Budgets/Budgets.css')).not.toMatch(/\.ref-panel-main:has\(\.budget-list\)/);
    const rule = painel.nodes.find((node) => node.type === 'rule' && node.selector === 'html:root body .budget-list');
    for (const prop of ['--bl-ink', '--bl-muted', '--bl-surface', '--bl-line']) {
      expect(rule.nodes.find((node) => node.prop === prop)?.value).toMatch(/^var\(--pn-[a-z-]+\)$/);
    }
  });

  it('assinatura e avaliacoes: cabecalho sem cartao em volta de outro cartao; "Ativar o Pro" no botao da base', () => {
    expect(decls(/:is\(\.subscription-v3-hero, \.reviews-dashboard-hero\)$/, 'background').join(' ')).toMatch(/transparent/);
    expect(decls(/:is\(\.subscription-v3-hero, \.reviews-dashboard-hero\)$/, 'border').join(' ')).toMatch(/^0/);
    expect(decls(/\.subscription-v3-primary$/, 'background').join(' ')).toContain('var(--ip-ouro)');
    expect(decls(/\.subscription-v3-primary$/, 'color').join(' ')).toContain('var(--ip-preto)');
    expect(decls(/\.reviews-list-item$/, 'background').join(' ')).toContain('var(--pn-cartao-suave)');
  });

  it('configuracoes: icones das linhas num tom so', () => {
    expect(decls(/:is\(\.settings-v2__row-icon, \.settings-v2__choice-icon\)$/, 'background').join(' ')).toContain('var(--pn-realce-suave)');
  });

  it('a cor que o instalador escolhe para o proprio perfil nao e sobrescrita pelo polimento', () => {
    expect(painelCss).not.toMatch(/\.ig-profile-primary-action|\.ig-profile-avatar-wrap/);
  });

  it('aviso de confirmar e-mail tem estilo tambem fora do painel, sem passar por cima da regra do painel', () => {
    const rule = painel.nodes.find((node) => node.type === 'rule' && node.selector === 'html:root body .email-verification-notice');
    expect(rule?.nodes.find((node) => node.prop === 'border-radius')?.value).toBe('var(--raio-card)');
    expect(rule.nodes.every((node) => node.type !== 'decl' || !node.important)).toBe(true);
  });

  it('vitrine: todos os titulos de secao na fonte de titulo e cartoes de loja com os quatro cantos iguais', () => {
    expect(decls(/\.lp6-process-intro h2$/, 'font-family').join(' ')).toContain('var(--fonte-titulo)');
    expect(decls(/\.lp6-store-card \.lp6-store-visual$/, 'border-radius').join(' ')).toBe('var(--raio-card)');
  });
});
