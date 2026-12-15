// @vitest-environment jsdom
// Rodada 7 (10/12/2026): segura o acabamento de produto de referencia (ver docs/polimento-r7-2026-12-10.md).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EstadoErro, EstadoVazio } from '../components/Layout/Estado';

const ler = (caminho) => readFileSync(resolve(process.cwd(), 'src', caminho), 'utf8');
const css = ler('styles/rodada7.css');

afterEach(cleanup);

describe('rodada 7: folha de acabamento', () => {
  it('entra no app depois do refino', () => {
    const entrada = ler('index.jsx');
    expect(entrada.indexOf("./styles/rodada7.css")).toBeGreaterThan(entrada.indexOf("./styles/refino.css"));
  });

  it('só usa letra da escala (13) e nada de degradê, keyframes ou serifa', () => {
    const tamanhos = [...css.matchAll(/font-size: ([\d.]+)px/g)].map((m) => Number(m[1]));
    expect(tamanhos.length).toBeGreaterThan(0);
    expect(tamanhos.every((t) => [13, 15, 17, 24].includes(t))).toBe(true);
    expect(css).not.toMatch(/gradient|@keyframes|serif/);
  });

  it('transições curtas (150 ms) e desligadas para quem pede menos movimento', () => {
    const duracoes = [...css.matchAll(/transition: ([^;]+);/g)].flatMap((m) => [...m[1].matchAll(/([\d.]+)s/g)].map((d) => Number(d[1])));
    expect(duracoes.length).toBeGreaterThan(0);
    expect(duracoes.every((d) => d >= 0.15 && d <= 0.2)).toBe(true);
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
  });

  it('algarismos de largura fixa em tabela, soma e contador', () => {
    expect(css).toMatch(/:is\(table,[^)]*\.ol-valor[^)]*\) \{\s*font-variant-numeric: tabular-nums;/);
  });

  it('cabeçalho da tabela do admin quieto: 13/600, sem fundo', () => {
    expect(css).toMatch(/\.ip-admin-table thead th \{[^}]*background: transparent;[^}]*font-size: 13px;[^}]*font-weight: 600;/);
  });

  it('todo campo do painel foca com a mesma borda de realce', () => {
    expect(css).toMatch(/:is\(input:not\(\[type='checkbox'\]\):not\(\[type='radio'\]\), textarea, select\):focus-visible \{[^}]*outline: 2px solid var\(--rd-accent-text\) !important/);
  });
});

describe('rodada 7: toque e placeholder', () => {
  it('avatar do topo no celular com 44 px e placeholder do Entrar na cor de apoio', () => {
    expect(css).toMatch(/\.ref-panel-mobile-header nav \.ref-panel-avatar \{[^}]*width: 44px !important;[^}]*height: 44px !important;/);
    expect(css).toMatch(/\.client-login-input-wrap\) > input::placeholder \{[^}]*color: var\(--rd-muted\);/);
  });
});

describe('rodada 7: estado vazio com ilustração própria', () => {
  it('o vazio desenha a ilustração atrás do ícone e mantém título, frase e ação', () => {
    const { container, getByText, getByRole } = render(<EstadoVazio icone="pedido" titulo="Nenhum produto ainda" acao={<button type="button">Novo produto</button>}>Cadastre o primeiro.</EstadoVazio>);
    const ilustracao = container.querySelector('.tl-estado-ilustracao > svg.tl-ilustracao');
    expect(ilustracao).toBeTruthy();
    expect(ilustracao.getAttribute('aria-hidden')).toBe('true');
    expect(ilustracao.textContent.trim()).toBe('');
    expect(container.querySelector('.tl-estado-ilustracao > .tl-icone')).toBeTruthy();
    expect(getByText('Nenhum produto ainda')).toBeTruthy();
    expect(getByText('Cadastre o primeiro.')).toBeTruthy();
    expect(getByRole('button', { name: 'Novo produto' })).toBeTruthy();
  });

  it('o erro continua só com o ícone de aviso (sem ilustração)', () => {
    const { container } = render(<EstadoErro>Confira a internet.</EstadoErro>);
    expect(container.querySelector('.tl-ilustracao')).toBeNull();
  });
});

describe('rodada 7: faixa de provas da página inicial', () => {
  it('número e legenda com 4 px entre eles (o auditor acusava "colado" com 2 px)', () => {
    expect(ler('components/Public/ClientLanding.css')).toMatch(/\.vt-confianca li \{\s*display: grid;\s*gap: 4px;/);
  });
});
