// Call de 15/12/2026: barra do topo que mudava de altura no orcamento, textos cortados e tabela de clientes.
// A medicao no navegador esta descrita em REGRESSOES.md; aqui ficam travadas as regras que corrigiram a causa.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const raiz = (file) => postcss.parse(readFileSync(path.resolve(__dirname, '..', file), 'utf8'));
const regras = (file, filtro) => {
  const achadas = [];
  raiz(file).walkRules((rule) => {
    if (!filtro.test(rule.selector)) return;
    const decls = {};
    rule.walkDecls((decl) => { decls[decl.prop] = decl.value; });
    achadas.push({ seletor: rule.selector, media: rule.parent.type === 'atrule' ? rule.parent.params : '', decls });
  });
  return achadas;
};

describe('barra do topo do orçamento', () => {
  it('nenhuma etapa tem medidas próprias para a barra, o logo ou o título', () => {
    expect(regras('components/Budgets/BudgetWizard.css', /\[data-client-picker\].*\.quote-(topbar|wordmark)/)).toEqual([]);
  });

  it('tem a mesma altura fixa da barra do painel', () => {
    const [painel] = regras('index.css', /^\.dashboard-reference-layout \.ref-panel-topbar$/).filter(({ decls }) => decls.height);
    const [orcamento] = regras('styles/painel.css', /^html:root body \.quote-wizard \.quote-topbar$/).filter(({ decls }) => decls.height);
    expect(painel.decls.height).toBe('70px');
    expect(orcamento.decls).toMatchObject({ height: painel.decls.height, flex: 'none' });
  });
});

describe('texto cortado no orçamento', () => {
  it('a margem do menu lateral some junto com ele (até 1023px), inclusive recolhido', () => {
    const margens = regras('index.css', /^\.dashboard-reference-layout( \.ref-panel-shell\.is-collapsed)? \.ref-panel-main/)
      .filter(({ decls }) => decls['padding-left'] !== undefined);
    const aberta = margens.findIndex(({ decls }) => decls['padding-left'] === '248px');
    const zerada = margens.findIndex(({ media, decls }) => media === '(max-width: 1023px)' && parseInt(decls['padding-left'], 10) === 0);
    expect(aberta).toBeGreaterThanOrEqual(0);
    expect(zerada).toBeGreaterThan(aberta);
    expect(margens[zerada].seletor).toContain('.is-collapsed .ref-panel-main');
  });

  it('a busca reserva o lugar do texto inteiro e quem desce de linha são os botões', () => {
    const desktop = (filtro) => regras('components/Budgets/Lista.css', filtro).filter(({ media }) => media === '(min-width: 900px)');
    const [ferramentas] = desktop(/\.ol-ferramentas$/);
    const [busca] = desktop(/\.ol-busca$/);
    expect(ferramentas.decls).toMatchObject({ display: 'flex', 'flex-wrap': 'wrap' });
    expect(busca.decls['min-width']).toContain('20em');
  });

  it('no pedido do cliente, o nome do ambiente não quebra no meio da palavra ao ser escolhido', () => {
    const colunas = regras('components/Public/RequestComposer.css', /^\.client-request-redesign \.request-choice-grid--rooms$/);
    expect(colunas[0]).toMatchObject({ media: '', decls: { 'grid-template-columns': 'repeat(7, minmax(0, 1fr))' } });
    expect(colunas[1]).toMatchObject({ media: '(max-width: 1500px)', decls: { 'grid-template-columns': 'repeat(4, minmax(0, 1fr))' } });
    const [nome] = regras('components/Public/RequestComposer.css', /\.request-choice-grid--rooms \.request-choice strong$/);
    expect(nome.decls['overflow-wrap']).toBe('normal');
    const [cartao] = regras('components/Public/RequestComposer.css', /\.request-choice-grid--rooms \.request-choice$/);
    expect(cartao.seletor).toMatch(/^html\[data-site-theme\]/);
  });

  it('as setas do campo numérico não tomam o lugar do valor ao clicar', () => {
    const [setas] = regras('components/Budgets/BudgetWizard.css', /::-webkit-inner-spin-button/);
    expect(setas.decls.appearance).toBe('none');
  });
});

describe('Clientes', () => {
  it('vira tabela só no computador; abaixo de 900px nada muda', () => {
    const tabela = regras('components/Clients/Clients.css', /\.clients-directory-table$/).filter(({ decls }) => decls.display?.startsWith('table'));
    expect(tabela.map(({ media }) => media)).toEqual(['(min-width: 900px)']);
  });
});

describe('Catálogo', () => {
  it('a seção não se chama mais "Produtos" no menu nem na tela, e a rota continua /products', () => {
    for (const file of ['components/Layout/InstallerPanelShell.jsx', 'components/Layout/Sidebar.jsx']) {
      const fonte = readFileSync(path.resolve(__dirname, '..', file), 'utf8');
      expect(fonte).toMatch(/to: '\/products', label: 'Catálogo'/);
    }
    for (const file of ['components/Products/Products.jsx', 'components/Budgets/QuoteProductCatalog.jsx', 'components/Budgets/BudgetForm.jsx']) {
      const fonte = readFileSync(path.resolve(__dirname, '..', file), 'utf8');
      expect(fonte).not.toMatch(/\bprodutos?\b/i);
    }
  });
});
