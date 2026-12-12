// Rodada 5 do polimento (07/12/2026): o que foi fechado e nao pode voltar.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ler = (caminho) => readFileSync(resolve(process.cwd(), 'src', caminho), 'utf8');

describe('barra inferior opaca', () => {
  it('fundo sólido, sem transparência nem desfoque: o texto da lista não aparece por baixo', () => {
    const telas = ler('styles/telas.css');
    const bloco = telas.match(/\.dashboard-reference-layout \.ref-panel-bottom-nav \{[^}]*padding-left: max\(12px[^}]*\}/)[0];
    expect(bloco).toMatch(/background: var\(--rd-surface\) !important/);
    expect(bloco).toMatch(/backdrop-filter: none !important/);
    expect(bloco).not.toMatch(/rgba\(/);
  });
});

describe('entrar como cliente no celular', () => {
  const entrada = ler('styles/entrada.css');
  it('o bloco escuro de propaganda sai e a logo fica acima do cartão', () => {
    expect(entrada).toMatch(/@media \(max-width: 980px\) \{[\s\S]*\.client-login-page \.client-login-left \{\s*display: none !important/);
    expect(entrada).toMatch(/\.client-login-page \.client-login-logo-topo \{\s*display: block/);
    expect(ler('components/Auth/ClientLogin.jsx')).toMatch(/className="client-login-logo-topo"/);
  });
});

describe('painel do administrador', () => {
  const css = ler('components/Admin/AdminWorkspace.css');
  it('botões no sistema do painel: pílula de 44 px, primário dourado', () => {
    expect(css).toMatch(/\.ip-admin \.ip-admin-btn\.is-primary \{[^}]*background: var\(--rd-accent\)/);
    expect(css).toMatch(/\.ip-admin \.ip-admin-link \{[^}]*min-height: 44px;[^}]*border-radius: 999px/);
  });

  it('no celular a tabela vira lista de cartões com o rótulo de cada valor', () => {
    const celular = css.slice(css.lastIndexOf('@media (max-width: 720px)'));
    expect(celular).toMatch(/\.ip-admin-table :is\(tbody, tr, th, td\) \{\s*display: block/);
    expect(celular).toMatch(/tbody td::before \{\s*content: attr\(data-label\)/);
    expect(celular).not.toMatch(/thead \{[^}]*display: none/);
    expect(ler('components/Admin/AdminWorkspace.jsx')).toMatch(/<td key=\{columns\[index\]\} data-label=\{columns\[index\]\}>/);
  });
});

describe('PDF usa o carregando único', () => {
  it('a prévia carrega com o componente de estado', () => {
    const pdf = ler('components/PdfBranding/PdfBranding.jsx');
    expect(pdf).toMatch(/<EstadoCarregando embutido linhas=\{4\}>Carregando prévia…<\/EstadoCarregando>/);
    expect(pdf).not.toMatch(/<p role="status">Carregando prévia/);
  });
});
