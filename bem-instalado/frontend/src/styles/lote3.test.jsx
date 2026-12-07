// @vitest-environment jsdom
// Rodada 3, lote 3 (07/12/2026): Configurações, Oportunidades, Agenda, Notificações, Clientes, editor do perfil e PDF.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { telefoneLegivel } from '../components/Clients/Clients';

const ler = (arquivo) => fs.readFileSync(path.resolve(__dirname, '..', arquivo), 'utf8');

describe('Clientes', () => {
  it('telefone salvo só com dígitos aparece formatado (saía "48990000001")', () => {
    expect(telefoneLegivel('48990000001')).toBe('(48) 99000-0001');
    expect(telefoneLegivel('4833334444')).toBe('(48) 3333-4444');
    expect(telefoneLegivel('+55 48 99000-0001')).toBe('(48) 99000-0001');
  });

  it('o que não é telefone brasileiro fica como está (e-mail, número curto, vazio)', () => {
    expect(telefoneLegivel('ana@exemplo.test')).toBe('ana@exemplo.test');
    expect(telefoneLegivel('12345')).toBe('12345');
    expect(telefoneLegivel('')).toBe('');
    expect(telefoneLegivel(null)).toBe('');
  });

  it('a lista e a ficha usam o telefone formatado', () => {
    const jsx = ler('components/Clients/Clients.jsx');
    expect(jsx).toContain("telefoneLegivel(tidy(client.whatsapp) || tidy(client.phone))");
    expect(jsx).toContain("['Telefone', telefoneLegivel(client.phone)]");
  });
});

describe('Configurações', () => {
  const jsx = ler('components/Settings/Settings.jsx');
  const css = ler('components/Settings/Settings.css');

  it('a lista geral leva a todas as páginas, inclusive Contas bloqueadas (antes só as abas chegavam lá)', () => {
    for (const id of ['tema', 'espacamento', 'animacoes', 'meus-dados', 'bloqueios', 'exclusao']) {
      expect(jsx).toContain(`<PreferenceRow id="${id}"`);
    }
  });

  it('no celular as abas somem (repetiam a lista) e as páginas internas ganham Voltar', () => {
    expect(css).toMatch(/@media \(max-width: 1023px\) \{\s*html:root body \.settings-v2 \.settings-v2__tabs \{\s*display: none;/);
    expect(jsx).toMatch(/tab !== 'geral' \? <Link className="settings-v2__voltar" to="\/settings">/);
  });
});

describe('Oportunidades', () => {
  const jsx = ler('components/Opportunities/Opportunities.jsx');
  const css = ler('components/Opportunities/Opportunities.css');

  it('menos controles antes do primeiro pedido: Atualizar em ícone, região junto dos filtros, uso do plano depois da lista', () => {
    expect(css).toMatch(/\.opp-toolbar \.opp-region \{\s*display: none;/);
    expect(css).toMatch(/\.opp-toolbar:has\(> \.opp-secondary\.is-active\) \.opp-region/);
    expect(css).toMatch(/\.opp-plan-usage \{\s*order: 5;/);
    expect(jsx).toMatch(/className="opp-secondary opp-atualizar"[^>]*title="Atualizar"/);
  });

  it('o link para clientes continua na tela, depois da lista', () => {
    expect(jsx).toMatch(/className="opp-rodape">[^<]*<Link to="\/profile#link-para-clientes">Link para clientes<\/Link>/);
  });
});

describe('Agenda', () => {
  it('no celular o mês vem antes do dia escolhido', () => {
    const css = ler('styles/redesenho.css');
    expect(css).toMatch(/\.agenda-board-columns > \.agenda-board-day-panel \{\s*order: 1;/);
    expect(css).not.toMatch(/\.agenda-board-day-panel \{\s*order: -1;/);
  });
});

describe('Notificações', () => {
  it('sem dois botões grandes acima das abas: engrenagem no título e "Marcar todas" junto do filtro', () => {
    const jsx = ler('components/Notifications/Notifications.jsx');
    const cabecalho = jsx.slice(jsx.indexOf('notifications-heading-actions'), jsx.indexOf('notifications-preferences" hidden'));
    expect(cabecalho).not.toContain('Marcar todas como lidas');
    expect(cabecalho).toContain('<span className="sr-only">Preferências</span>');
    const barra = jsx.slice(jsx.indexOf('className="notifications-toolbar"'));
    expect(barra).toContain('className="notifications-ler-todas"');
  });
});

describe('Salvar sempre à mão no celular (editor do perfil e PDF)', () => {
  it('a barra de salvar do editor do perfil fica fixa acima da barra inferior', () => {
    const css = ler('components/Profile/MeuPerfil.css');
    expect(css).toMatch(/\.profile-editor-page \.profile-editor-footer \{\s*position: fixed;[^}]*bottom: calc\(80px \+ env\(safe-area-inset-bottom\)\)/);
  });

  it('no PDF a prévia aparece em miniatura ao personalizar e o salvar fica fixo só para quem pode salvar', () => {
    const css = ler('components/PdfBranding/PdfBranding.css');
    expect(css).toMatch(/\[data-mobile-view='edit'\] \.quote-studio-preview \{\s*display: block;\s*order: -1;/);
    expect(css).toMatch(/\[data-pro='sim'\]\[data-mobile-view='edit'\] \.quote-studio-save \{\s*position: fixed;/);
    expect(ler('components/PdfBranding/PdfBranding.jsx')).toContain("if (mobileView === 'edit') setMobileView('preview');");
  });
});

describe('Consistência entre as telas do painel', () => {
  const css = ler('styles/telas.css');

  it('um título só (24/700) e a mesma margem lateral (16 px) em todas as telas do painel', () => {
    expect(css).toMatch(/main\.ref-panel-content h1 \{\s*margin-top: 0 !important;[^}]*font-size: 24px !important;[^}]*font-weight: 700 !important;/);
    expect(css).toMatch(/@media \(max-width: 767px\) \{\s*html:root body \.dashboard-reference-layout main\.ref-panel-content \{\s*padding-inline: 16px !important;/);
  });

  it('o tema escuro não promete azul (os destaques são dourados)', () => {
    expect(ler('components/Settings/Settings.jsx')).not.toContain('destaques em azul');
  });
});
