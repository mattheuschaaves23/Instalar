// @vitest-environment jsdom
// App do iPhone (App Store, diretrizes 3.1.1 e 3.1.3): o Pro so se compra no site e nao existe
// compra pela Apple. Ordem do Fellipe em 09/12/2026 (opcao a): no iPhone nenhuma tela mostra
// plano, Pro, comparacao Gratis x Pro, cota que empurra para o Pro nem caminho para a tela de
// plano. Quem ja e Pro usa os recursos normalmente. Android e site ficam exatamente como antes.
// O inventario do codigo (iosPlanSource.test.js) acusa texto de plano novo, por exemplo no
// merge do redesenho.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router';

const fx = vi.hoisted(() => ({ platform: 'ios', subscription: {}, data: {}, confirm: null }));
vi.mock('./nativePlatform', () => ({
  isNativeStoreApp: () => fx.platform !== 'web',
  isIosInstallerApp: () => fx.platform === 'ios',
  getNativeStorePlatform: () => fx.platform,
}));
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ loading: false, user: { id: 71, name: 'Conta ficticia', account_type: 'installer' }, login: vi.fn(), logout: vi.fn(), register: vi.fn() }),
}));
vi.mock('../contexts/SubscriptionContext', () => ({ useSubscription: () => fx.subscription }));
vi.mock('../contexts/ConfirmContext', () => ({ useConfirm: () => fx.confirm }));
vi.mock('../hooks/useAuthCapabilities', () => ({ default: () => ({ password_reset: true, oauth: { google: false } }) }));
vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(async (path) => ({ data: fx.data[path] ?? [] })),
    post: vi.fn(async () => ({ data: {} })), put: vi.fn(async () => ({ data: {} })), delete: vi.fn(async () => ({ data: {} })),
    defaults: { baseURL: 'https://api.example.test/api' },
  },
}));
vi.mock('../components/Security/Turnstile', () => ({ default: () => null, isTurnstileEnabled: () => false }));
vi.mock('../components/Layout/panelBadgeCounts', () => ({
  PANEL_BADGE_REFRESH_EVENT: 'panel-badges-refresh', formatPanelBadgeCount: String, getPanelBadgeValue: () => null,
  usePanelBadgeCounts: () => ({}), notifyPanelBadgeCountsChanged: vi.fn(),
}));
vi.mock('../services/webPushNotifications', () => ({
  getWebPushSupport: vi.fn(() => ({ supported: true, enabled: false })),
  webPushStatusMessage: vi.fn(() => 'Ative os avisos para receber atualizações.'),
  registerWebPushNotifications: vi.fn(async () => ({ permission: 'granted', enabled: true })),
}));
vi.mock('../components/Opportunities/MarketplaceProposal', () => ({ default: () => null }));

import PlanUsage, { ProFeatureNotice } from '../components/Subscription/PlanUsage';
import Opportunities, { OpportunityDetail } from '../components/Opportunities/Opportunities';
import PdfBranding from '../components/PdfBranding/PdfBranding';
import Register from '../components/Auth/Register';
import Login from '../components/Auth/Login';
import { SidebarContent } from '../components/Layout/InstallerPanelShell';
import { ProfilePublications } from '../components/Profile/ProfileSocialMedia';
import Dashboard from '../components/Dashboard/Dashboard';
import Clients from '../components/Clients/Clients';
import Budgets from '../components/Budgets/Budgets';
import ReviewsDashboard from '../components/Reviews/ReviewsDashboard';
import ClientProfileLink from '../components/Profile/ClientProfileLink';
import Settings from '../components/Settings/Settings';
import Notifications from '../components/Notifications/Notifications';
import { NotificationProvider, useNotifications } from '../contexts/NotificationContext';
import SupportCentral, { PERGUNTAS } from '../components/Support/SupportCentral';
import Products from '../components/Products/Products';

HTMLDialogElement.prototype.showModal ??= function showModal() { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function close() { this.removeAttribute('open'); };

// Texto visivel que fala de plano. "Pro" so com maiuscula ("pro cliente" e portugues comum).
// "Assinatura" tambem e a do papel: identidade do PDF e linhas para o cliente assinar.
const PLAN_WORDS = /\bplanos?\b|\bassinaturas?\b|\bassin(?:e|ar)\b|\bgr[aá]tis\b|\bgratuito\b|\bupgrade\b|\bexclusivo\b|sem cobran[cç]a/i;
const SIGNATURE = /assinatura visual|linhas para assinatura|assinatura do (?:cliente|instalador)/gi;
const PRO_WORD = /\bPro\b/;
const PLAN_LINK = /href="\/subscription/;

const visible = (markup) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const staticMarkup = (element) => renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>);

async function domMarkup(path, element) {
  const { container } = render(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
  return container.innerHTML;
}

function expectNoPlan(markup, label) {
  const text = visible(markup).replace(SIGNATURE, ' ');
  expect(text, `${label}: texto de plano no iPhone`).not.toMatch(PLAN_WORDS);
  expect(text, `${label}: "Pro" no iPhone`).not.toMatch(PRO_WORD);
  expect(markup, `${label}: link para a tela de plano no iPhone`).not.toMatch(PLAN_LINK);
}

function setPlan(plan) {
  const pro = plan === 'pro';
  fx.subscription = {
    isPro: pro, loading: false,
    subscription: { plan, access_mode: plan, payment_mode: 'asaas', pricing: { amount: 49.9, period: 'mês' } },
    planAccess: {
      is_pro: pro,
      limits: pro ? {} : { clients: 15, monthly_interests: 5, monthly_budgets: 5, availability_slots: 6, portfolio_photos: 3 },
      usage: { clients: 2, monthly_interests: 5, monthly_budgets: 2, availability_slots: 1 },
    },
    refreshSubscription: vi.fn(async () => null),
  };
}

const limitEligibility = { can_express_interest: false, requirement_code: 'FREE_INTEREST_LIMIT', message: 'Você usou os 5 interesses deste mês. No Pro, os interesses são ilimitados.' };
const order = { id: 42, service_label: 'Instalação de papel', status: 'open', city: 'Palhoça', state: 'SC', client_name: 'Cliente ficticio', photo_urls: [] };
const planNotifications = [
  { id: 6, title: 'Pagamento confirmado', message: 'Sua assinatura foi ativada com sucesso.', type: 'success', read: false, created_at: '2026-12-09T12:00:00Z' },
  { id: 5, title: 'Assinatura atualizada pelo administrador', message: 'Seu plano InstalarPro Pro foi ativado.', type: 'success', read: false, created_at: '2026-12-09T11:00:00Z' },
  { id: 4, title: 'Pagamento revertido', message: 'A Asaas informou um estorno ou cancelamento. A validade da assinatura foi atualizada.', type: 'warning', read: false, created_at: '2026-12-09T10:00:00Z' },
  { id: 7, title: 'Novidade no InstalarPro', message: 'Conheça o plano Pro.', type: 'info', read: false, created_at: '2026-12-09T13:00:00Z' },
];
const operationalExamples = [
  { id: 8, title: 'Plano de manutenção', message: 'O suporte fará uma atualização hoje.', type: 'info', read: true, created_at: '2026-12-09T13:00:00Z' },
  { id: 9, title: 'Orçamento aprovado: Linha Pro', message: 'Falta só a assinatura do cliente no orçamento.', type: 'success', action_path: '/budgets', read: true, created_at: '2026-12-09T13:00:00Z' },
  { id: 10, title: 'Pagamento da instalação', message: 'Confira a forma de pagamento do serviço.', type: 'info', read: true, created_at: '2026-12-09T13:00:00Z' },
];
const otherNotifications = [
  { id: 2, title: 'Orçamento aprovado', message: 'O orçamento #1041 foi aprovado.', type: 'success', read: true, created_at: '2026-12-01T12:00:00Z' },
  { id: 1, title: 'Instalação agendada', message: 'Confira os detalhes.', type: 'info', read: true, created_at: '2026-12-01T10:00:00Z' },
];
const sponsorAd = { id: 1, title: 'Parceiro de teste', description: 'Materiais para instalação', media_type: 'text', link_url: 'https://example.test/catalogo', cta_label: 'Ver catálogo' };
const ownSiteAd = { id: 2, title: 'Novidade no app', description: 'Veja no site', media_type: 'text', link_url: 'https://instalarpro.com.br/subscription', cta_label: 'Ver no site' };

beforeEach(() => {
  fx.platform = 'ios';
  setPlan('free');
  fx.confirm = vi.fn(async () => false);
  fx.data = {
    '/users/dashboard-overview': { month: '2026-11', months: [{ month: '2026-11', revenue: '3250.00', approved: 2, pending: 1, rejected: 1, installations: 5 }], upcoming: [] },
    // O painel mostra um anúncio por vez, o primeiro da lista.
    '/public/dashboard-ads': { ads: [ownSiteAd, sponsorAd] },
    '/opportunities': { opportunities: [order], eligibility: limitEligibility, stats: { open: 1 }, regions: [], pagination: { total: 1, limit: 20, offset: 0, has_more: false } },
    '/clients': [{ id: 1, name: 'Rafael Costa', city: 'Palhoça', state: 'SC' }, { id: 2, name: 'Ana Lima', city: 'Palhoça', state: 'SC' }],
    '/budgets': [{ id: 1041, client_name: 'Rafael Costa', created_at: '2026-11-18T12:00:00Z', status: 'pending', total_amount: 450 }],
    '/users/reviews-dashboard': { summary: { review_count: 3, average_rating: 4.7, comment_rate: 66, commented_count: 2, current_month_count: 1, monthly_delta: 1, last_review_at: '2026-11-20T12:00:00Z' }, reviews: [], monthly_series: [{ month: '2026-11', review_count: 2, average_rating: 4.5 }], rating_distribution: [], profile: { id: 71 } },
    '/users/client-link': { status: 'plan_required' },
    '/notifications': [...planNotifications, ...otherNotifications],
    '/products': [{ id: 1, name: 'Papel ficticio', price: 120 }],
  };
});
afterEach(cleanup);

// Telas do painel do instalador que falavam de plano (com dados de conta Gratis).
const staticScreens = {
  'uso do plano': () => <PlanUsage usageKey="clients" />,
  'aviso de recurso Pro': () => <ProFeatureNotice title="Gráficos no plano Pro">Veja os gráficos.</ProFeatureNotice>,
  'pedido no limite de interesses': () => <OpportunityDetail eligibility={limitEligibility} item={order} onClose={() => {}} onInterest={() => {}} onUpdated={() => {}} sending={false} />,
  'PDF profissional': () => <PdfBranding />,
  cadastro: () => <Register />,
  login: () => <Login />,
  'menu do painel': () => <SidebarContent badgeCounts={{}} initials="CF" userName="Conta ficticia" />,
  'publicações do perfil': () => <ProfilePublications apiBaseUrl="" canEdit limit={3} onCover={() => {}} onRemove={() => {}} onUpload={() => {}} photos={[]} uploading={false} />,
};
const domScreens = {
  início: ['/dashboard', () => <Dashboard />],
  clientes: ['/clients', () => <Clients />],
  orçamentos: ['/budgets', () => <Budgets />],
  oportunidades: ['/opportunities', () => <Opportunities />],
  'oportunidades: pedido aberto': ['/opportunities?pedido=42', () => <Opportunities />],
  avaliações: ['/reviews', () => <ReviewsDashboard />],
  'link para clientes': ['/profile', () => <ClientProfileLink />],
  'configurações: espaçamento': ['/settings?aba=espacamento', () => <Settings />],
  notificações: ['/notifications', () => <Notifications />],
  produtos: ['/products', () => <Products />],
};

// Central de ajuda do redesenho (07/12/2026): com todas as perguntas abertas.
const supportChat = { loading: false, error: null, messages: [], conversation: null };
const supportIdeas = { loading: false, error: null, items: [] };
function renderSupportAll() {
  const { container } = render(<MemoryRouter initialEntries={['/support']}><SupportCentral changeView={() => {}} chat={supportChat} ideas={supportIdeas} view="" /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: /Ver todas as perguntas/ }));
  return container;
}

describe('iPhone, conta Grátis: nenhuma tela fala de plano nem leva à tela de plano', () => {
  it.each(Object.entries(staticScreens))('%s', (name, Screen) => {
    expectNoPlan(staticMarkup(<Screen />), name);
  });

  it.each(Object.entries(domScreens))('%s', async (name, [path, Screen]) => {
    expectNoPlan(await domMarkup(path, <Screen />), name);
  });

  it('limite de interesses: explica o limite sem citar plano e sem botão para outra tela', () => {
    const markup = staticMarkup(<OpportunityDetail eligibility={limitEligibility} item={order} onClose={() => {}} onInterest={() => {}} onUpdated={() => {}} sending={false} />);
    expect(visible(markup)).toContain('Você atingiu o limite de novos interesses deste mês.');
    expect(visible(markup)).not.toContain('Tenho interesse');
  });

  it('PDF: aponta para os orçamentos, sem expor modelos ou botão de salvar', () => {
    const text = visible(staticMarkup(<PdfBranding />));
    expect(text).toContain('Ver orçamentos');
    for (const model of ['Básico', 'Gratuito', 'Estúdio', 'Clássico', 'Técnico']) expect(text).not.toContain(model);
    expect(text).not.toContain('Salvar modelo');
  });

  it('oportunidades: sem o atalho "Link para clientes", que é do Pro', async () => {
    const text = visible(await domMarkup('/opportunities', <Opportunities />));
    expect(text).toContain('Você atingiu o limite de novos interesses deste mês.');
    expect(text).not.toContain('Link para clientes');
  });

  it('espaçamento: não oferece o modo compacto', async () => {
    const text = visible(await domMarkup('/settings?aba=espacamento', <Settings />));
    expect(text).toContain('Espaçoso');
    expect(text).not.toContain('Compacto');
  });

  it('exclusão de conta: o aviso final não cita assinatura', async () => {
    render(<MemoryRouter initialEntries={['/settings?aba=exclusao']}><Settings /></MemoryRouter>);
    fireEvent.change(await screen.findByRole('textbox', { name: /Para confirmar, digite/ }), { target: { value: 'EXCLUIR' } });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }));
    await waitFor(() => expect(fx.confirm).toHaveBeenCalled());
    expect(fx.confirm.mock.calls[0][0].message).not.toMatch(/assinatura/i);
  });

  it('notificações de pagamento e assinatura não aparecem; as do trabalho seguem', async () => {
    fx.data['/notifications'].push(...operationalExamples);
    const markup = await domMarkup('/notifications', <Notifications />);
    const text = visible(markup);
    expect(text).toContain('Orçamento aprovado');
    expect(text).toContain('Instalação agendada');
    for (const item of operationalExamples) expect(text).toContain(item.title);
    for (const item of planNotifications) expect(text).not.toContain(item.title);
    expect(markup).not.toMatch(PLAN_LINK);
  });

  it('contador de notificações do painel ignora as de pagamento e assinatura', async () => {
    fx.data['/notifications'].push(...operationalExamples);
    function Titles() {
      const { notifications } = useNotifications();
      return <ul>{notifications.map((item) => <li key={item.id}>{item.title}</li>)}</ul>;
    }
    render(<NotificationProvider><Titles /></NotificationProvider>);
    await screen.findByText('Orçamento aprovado');
    expect(screen.queryByText('Pagamento confirmado')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(otherNotifications.length + operationalExamples.length);
  });

  it('anúncio do painel que leva ao próprio site some; o de parceiro continua', async () => {
    const text = visible(await domMarkup('/dashboard', <Dashboard />));
    expect(text).toContain(sponsorAd.title);
    expect(text).not.toContain(ownSiteAd.title);
  });

  it('suporte: sem o assunto "Plano e limites" nem a pergunta que leva à Assinatura', () => {
    const container = renderSupportAll();
    expectNoPlan(container.innerHTML, 'suporte');
    expect(container.querySelectorAll('details.tl-acordeao')).toHaveLength(PERGUNTAS.filter((item) => item.assunto !== 'plano').length);
    expect(visible(container.innerHTML)).toContain('Como recebo pedidos de clientes?');
    expect(screen.queryByRole('button', { name: /Plano e limites/ })).toBeNull();
  });

  it('suporte: a busca não acha a pergunta dos limites do plano', () => {
    const { container } = render(<MemoryRouter initialEntries={['/support']}><SupportCentral changeView={() => {}} chat={supportChat} ideas={supportIdeas} view="" /></MemoryRouter>);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar ajuda' }), { target: { value: 'limites' } });
    expectNoPlan(container.innerHTML, 'suporte: busca');
  });

  it('formulário de orçamento: sem o botão "Adicionar ambiente (Pro)"', async () => {
    const { AddEnvironmentButton } = await import('../components/Budgets/BudgetForm');
    expect(AddEnvironmentButton, 'BudgetForm deve exportar AddEnvironmentButton').toBeTypeOf('function');
    expect(staticMarkup(<AddEnvironmentButton isPro={false} onClick={() => {}} />)).toBe('');
  });

  it('perfil: sem o campo "Meta mensal • Pro" bloqueado', async () => {
    const { MonthlyGoalField } = await import('../components/Profile/ProfileEditor');
    expect(MonthlyGoalField, 'ProfileEditor deve exportar MonthlyGoalField').toBeTypeOf('function');
    expect(staticMarkup(<MonthlyGoalField isPro={false} onChange={() => {}} value={0} />)).toBe('');
  });
});

describe('iPhone, conta Pro: os recursos continuam funcionando, sem a palavra Pro', () => {
  beforeEach(() => setPlan('pro'));

  it('início mostra os gráficos', async () => {
    const markup = await domMarkup('/dashboard', <Dashboard />);
    expect(visible(markup)).toContain('Evolução das vendas');
    expectNoPlan(markup, 'início (Pro)');
  });

  it('avaliações mostram as análises avançadas', async () => {
    const markup = await domMarkup('/reviews', <ReviewsDashboard />);
    expect(visible(markup)).toContain('Avaliações por mês');
    expectNoPlan(markup, 'avaliações (Pro)');
  });

  it('link para clientes pronto para copiar', async () => {
    fx.data['/users/client-link'] = { status: 'ready', url: 'https://instalarpro.com.br/installers/71#convite=abc' };
    const markup = await domMarkup('/profile', <ClientProfileLink />);
    expect(visible(markup)).toContain('Copiar link para clientes');
    expect(visible(markup)).toContain('Mande pelo WhatsApp');
    expectNoPlan(markup, 'link para clientes (Pro)');
  });

  it('PDF com os três modelos e o botão de salvar, sem selo Pro', () => {
    const markup = staticMarkup(<PdfBranding />);
    for (const model of ['Estúdio', 'Clássico', 'Técnico', 'Salvar modelo']) expect(visible(markup)).toContain(model);
    expect(visible(markup)).not.toContain('Básico');
    expectNoPlan(markup, 'PDF (Pro)');
  });

  it('oportunidades com o atalho "Link para clientes"', async () => {
    fx.data['/opportunities'] = { ...fx.data['/opportunities'], eligibility: { can_express_interest: true } };
    const markup = await domMarkup('/opportunities', <Opportunities />);
    expect(markup).toContain('href="/profile#link-para-clientes"');
    expectNoPlan(markup, 'oportunidades (Pro)');
  });

  it('modo compacto liberado, sem selo Pro', async () => {
    render(<MemoryRouter initialEntries={['/settings?aba=espacamento']}><Settings /></MemoryRouter>);
    const compact = await screen.findByRole('radio', { name: /Compacto/ });
    expect(compact.disabled).toBe(false);
    expect(screen.queryByText('Pro')).toBeNull();
  });

  it('menu sem "Assinatura" e sem "Instalador Pro"', () => {
    const markup = staticMarkup(<SidebarContent badgeCounts={{}} initials="CF" userName="Conta ficticia" />);
    expect(visible(markup)).toContain('Notificações');
    expectNoPlan(markup, 'menu (Pro)');
  });

  it('orçamento com vários ambientes: botão "Adicionar ambiente" sem "(Pro)"', async () => {
    const { AddEnvironmentButton } = await import('../components/Budgets/BudgetForm');
    const onClick = vi.fn();
    render(<AddEnvironmentButton isPro onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ambiente' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('meta mensal editável', async () => {
    const { MonthlyGoalField } = await import('../components/Profile/ProfileEditor');
    render(<MonthlyGoalField isPro onChange={() => {}} value={1500} />);
    const input = screen.getByRole('spinbutton');
    expect(input.disabled).toBe(false);
    expect(screen.getByText(/Meta mensal/).textContent.trim()).toBe('Meta mensal');
  });
});

describe('iPhone: a tela de plano não abre nem por link direto', () => {
  const guarded = async (path) => {
    const { InstallerAppGuard } = await import('../App');
    expect(InstallerAppGuard, 'App.jsx deve exportar InstallerAppGuard').toBeTypeOf('function');
    render(
      <MemoryRouter initialEntries={[path]}>
        <InstallerAppGuard>
          <Routes>
            <Route element={<p>Tela de plano</p>} path="/subscription/*" />
            <Route element={<p>Início do painel</p>} path="/dashboard" />
          </Routes>
        </InstallerAppGuard>
      </MemoryRouter>
    );
    await act(async () => {});
    return document.body.textContent;
  };

  it.each(['/subscription', '/subscription?checkout=success', '/subscription/qualquer'])('%s vai para o Início', async (path) => {
    fx.platform = 'ios';
    const text = await guarded(path);
    expect(text).toContain('Início do painel');
    expect(text).not.toContain('Tela de plano');
  });

  it.each(['android', 'web'])('%s continua abrindo a tela de plano', async (platform) => {
    fx.platform = platform;
    expect(await guarded('/subscription')).toContain('Tela de plano');
  });
});

// Android e site: o mesmo de antes (Android com "Ver meu plano" desde 18/11, site com convite ao Pro).
describe.each(['android', 'web'])('%s, conta Grátis: plano continua visível como antes', (platform) => {
  beforeEach(() => { fx.platform = platform; });
  const planLabel = platform === 'android' ? 'Ver meu plano' : 'Conhecer o Pro';

  it('uso do plano e aviso de recurso Pro com link para a tela de plano', () => {
    const usage = staticMarkup(<PlanUsage usageKey="clients" />);
    expect(usage).toMatch(PLAN_LINK);
    expect(visible(usage)).toContain(planLabel);
    const notice = staticMarkup(<ProFeatureNotice title="Gráficos no plano Pro">Veja os gráficos.</ProFeatureNotice>);
    expect(notice).toMatch(PLAN_LINK);
    expect(visible(notice)).toContain('Gráficos no plano Pro');
  });

  it('pedido no limite de interesses leva à tela de plano', () => {
    const markup = staticMarkup(<OpportunityDetail eligibility={limitEligibility} item={order} onClose={() => {}} onInterest={() => {}} onUpdated={() => {}} sending={false} />);
    expect(markup).toMatch(PLAN_LINK);
    expect(visible(markup)).toContain(limitEligibility.message);
  });

  it('telas com cota, comparação e selo Pro seguem iguais', async () => {
    expect(visible(await domMarkup('/dashboard', <Dashboard />))).toContain('Gráficos no plano Pro');
    cleanup();
    expect(visible(await domMarkup('/clients', <Clients />))).toContain('no plano Grátis');
    cleanup();
    expect(visible(await domMarkup('/budgets', <Budgets />))).toContain('Plano Grátis: 2 de 5 usados neste mês');
    cleanup();
    expect(visible(await domMarkup('/reviews', <ReviewsDashboard />))).toContain('O plano Pro libera');
    cleanup();
    expect(visible(await domMarkup('/profile', <ClientProfileLink />))).toContain('Exclusivo do plano Pro.');
    cleanup();
    const settings = visible(await domMarkup('/settings?aba=espacamento', <Settings />));
    expect(settings).toContain('O modo compacto está disponível no plano Pro.');
    expect(settings).toContain('Compacto');
  });

  it('PDF com os modelos Pro para experimentar e o selo Pro', () => {
    const text = visible(staticMarkup(<PdfBranding />));
    expect(text).not.toContain('Gratuito');
    expect(text).toContain('Estúdio Pro');
    expect(text).toContain('Experimente os três modelos');
    expect(text).toContain('Compare as três formas');
    expect(text).toContain('Salvar modelo');
  });

  it('oportunidades com o atalho "Link para clientes" também para quem é Grátis', async () => {
    expect(await domMarkup('/opportunities', <Opportunities />)).toContain('href="/profile#link-para-clientes"');
  });

  it('menu com Assinatura e o plano do instalador', () => {
    const text = visible(staticMarkup(<SidebarContent badgeCounts={{}} initials="CF" userName="Conta ficticia" />));
    expect(text).toContain('Assinatura');
    expect(text).toContain('Instalador Grátis');
  });

  it('cadastro e login falam do plano Grátis', () => {
    expect(visible(staticMarkup(<Register />))).toContain('Plano do instalador');
    expect(visible(staticMarkup(<Login />))).toContain('Plano Grátis permanente');
  });

  it('suporte com o assunto "Plano e limites" e a pergunta que leva à Assinatura', () => {
    const container = renderSupportAll();
    expect(container.querySelectorAll('details.tl-acordeao')).toHaveLength(PERGUNTAS.length);
    expect(visible(container.innerHTML)).toContain('Plano e limites');
    expect(visible(container.innerHTML)).toContain('Onde vejo os limites do meu plano?');
    expect(container.innerHTML).toMatch(PLAN_LINK);
  });

  it('notificações de pagamento continuam na lista', async () => {
    const text = visible(await domMarkup('/notifications', <Notifications />));
    for (const item of planNotifications) expect(text).toContain(item.title);
  });

  it('anúncio que leva ao próprio site continua no painel', async () => {
    expect(visible(await domMarkup('/dashboard', <Dashboard />))).toContain(ownSiteAd.title);
  });

  it('exclusão de conta avisa que a assinatura recorrente será cancelada', async () => {
    render(<MemoryRouter initialEntries={['/settings?aba=exclusao']}><Settings /></MemoryRouter>);
    fireEvent.change(await screen.findByRole('textbox', { name: /Para confirmar, digite/ }), { target: { value: 'EXCLUIR' } });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }));
    await waitFor(() => expect(fx.confirm).toHaveBeenCalled());
    expect(fx.confirm.mock.calls[0][0].message).toContain('Uma assinatura recorrente ativa será cancelada.');
  });

  it('botão de ambiente e meta mensal com a marca Pro', async () => {
    const { AddEnvironmentButton } = await import('../components/Budgets/BudgetForm');
    expect(visible(staticMarkup(<AddEnvironmentButton isPro={false} onClick={() => {}} />))).toContain('Adicionar ambiente (Pro)');
    const { MonthlyGoalField } = await import('../components/Profile/ProfileEditor');
    const goal = staticMarkup(<MonthlyGoalField isPro={false} onChange={() => {}} value={0} />);
    expect(visible(goal)).toContain('Meta mensal • Pro');
    expect(goal).toContain('disabled');
  });
});
