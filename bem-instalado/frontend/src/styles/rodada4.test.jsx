// @vitest-environment jsdom
// Rodada 4 do polimento (07/12/2026): o que foi fechado e nao pode voltar.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EstadoCarregando, EstadoErro, EstadoVazio } from '../components/Layout/Estado';
import PaginationControls from '../components/Layout/PaginationControls';

const ler = (caminho) => readFileSync(resolve(process.cwd(), 'src', caminho), 'utf8');
const refino = ler('styles/refino.css');
const telas = ler('styles/telas.css');

afterEach(cleanup);

describe('estados de tela: um componente só', () => {
  it('vazio mostra título, frase e ação', () => {
    render(<EstadoVazio icone="pedido" titulo="Nenhum produto ainda" acao={<button type="button">Novo produto</button>}>Cadastre o primeiro.</EstadoVazio>);
    expect(screen.getByText('Nenhum produto ainda')).toBeTruthy();
    expect(screen.getByText('Cadastre o primeiro.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Novo produto' })).toBeTruthy();
  });

  it('erro é um alerta com "Tentar novamente"', () => {
    const tentar = vi.fn();
    render(<EstadoErro onTentar={tentar}>Confira a internet.</EstadoErro>);
    expect(screen.getByRole('alert').textContent).toContain('Não deu para carregar');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(tentar).toHaveBeenCalledTimes(1);
  });

  it('carregando avisa o leitor de tela e desenha linhas no lugar do texto', () => {
    const { container } = render(<EstadoCarregando linhas={4}>Carregando produtos…</EstadoCarregando>);
    expect(screen.getByRole('status').textContent).toContain('Carregando produtos');
    expect(container.querySelectorAll('.tl-estado-linha').length).toBe(4);
  });

  it.each(['Clients/Clients.jsx', 'Agenda/Agenda.jsx', 'Notifications/Notifications.jsx', 'Opportunities/Opportunities.jsx', 'Budgets/Budgets.jsx', 'Reviews/ReviewsDashboard.jsx', 'Support/SupportCentral.jsx', 'Products/Products.jsx'])('%s usa o componente único', (arquivo) => {
    expect(ler(`components/${arquivo}`)).toMatch(/from '\.\.\/Layout\/Estado'/);
  });
});

describe('barra inferior e fim da página', () => {
  it('a barra tem margem lateral de 12 px no seletor que vence o painel.css', () => {
    expect(telas).toMatch(/\.dashboard-reference-layout\.aqua-panel-theme \.ref-panel-bottom-nav[^{]*\{[^}]*padding-left: max\(12px, env\(safe-area-inset-left\)\) !important/);
  });

  it('o conteúdo termina acima da barra: altura da barra + 24 px + área segura', () => {
    expect(telas).toMatch(/main\.ref-panel-content \{[^}]*padding-bottom: calc\(67px \+ 24px \+ env\(safe-area-inset-bottom\)\) !important/);
  });
});

describe('refino: letra, toque, botão primário, foco', () => {
  it('a folha de refino entra no app depois das telas', () => {
    const entrada = ler('index.jsx');
    expect(entrada.indexOf("./styles/refino.css")).toBeGreaterThan(entrada.indexOf("./styles/telas.css"));
  });

  it('só usa os tamanhos da escala (13, 15, 17, 24; 16 dentro de campo)', () => {
    const tamanhos = [...refino.matchAll(/font-size: ([\d.]+)px/g)].map((m) => Number(m[1]));
    expect(tamanhos.length).toBeGreaterThan(20);
    expect([...new Set(tamanhos)].sort((a, b) => a - b)).toEqual([13, 15, 16, 17, 24]);
  });

  it('alvos de toque: nenhum mínimo abaixo de 44 px', () => {
    const minimos = [...refino.matchAll(/min-(?:height|width): (\d+)px/g)].map((m) => Number(m[1]));
    expect(minimos.length).toBeGreaterThan(10);
    expect(Math.min(...minimos)).toBeGreaterThanOrEqual(44);
  });

  it('botão primário único: dourado liso de 48 px, sem degradê, inclusive o "Próximo" do tutorial', () => {
    const bloco = refino.match(/Botao primario: um desenho so[\s\S]*?\{([^}]*)\}/);
    expect(refino).toMatch(/\.profile-tutorial \.gold-button/);
    expect(bloco[1]).toMatch(/min-height: 48px !important/);
    expect(bloco[1]).toMatch(/background-image: none !important/);
    expect(bloco[1]).toMatch(/background: var\(--rd-accent\) !important/);
    expect(refino).not.toMatch(/linear-gradient|radial-gradient/);
  });

  it('foco visível e respeito a quem pede menos movimento', () => {
    expect(refino).toMatch(/:focus-visible[^{]*\{[^}]*outline: 2px solid var\(--rd-accent-text\) !important/);
    expect(refino).toMatch(/prefers-reduced-motion: reduce/);
  });

  it('não usa cor fixa azul nem roxa', () => {
    expect(refino).not.toMatch(/#(?:1d4ed8|2563eb|3b82f6|7c3aed|8b5cf6)/i);
  });
});

describe('paginação sem caixa alta, sem "<" e ">"', () => {
  it('os botões se chamam só "Anterior" e "Próxima"', () => {
    const mudar = vi.fn();
    render(<PaginationControls currentPage={1} totalPages={2} onPageChange={mudar} />);
    expect(screen.getByRole('button', { name: 'Anterior' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(mudar).toHaveBeenCalledWith(2);
    expect(refino).toMatch(/\.pagination-nav, \.pagination-number\) \{[^}]*text-transform: none !important/);
  });
});

describe('páginas de leitura na linguagem clara', () => {
  it.each(['Public/LegalPage.jsx', 'Public/AccountDeletionPage.jsx', 'Auth/EmailVerification.jsx'])('%s importa a folha de leitura', (arquivo) => {
    expect(ler(`components/${arquivo}`)).toMatch(/styles\/leitura\.css/);
  });
});
