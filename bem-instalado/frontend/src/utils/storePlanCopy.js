import { isIosInstallerApp, isNativeStoreApp } from './nativePlatform';

// App das lojas (Google Play e App Store): nenhuma tela diz para assinar, pagar ou
// ativar o Pro, nem mostra preco ou forma de pagamento, porque a compra so existe
// no site. As politicas de pagamento das duas lojas proibem levar o usuario a pagar
// fora do faturamento delas. O APK baixado do site e o mesmo build e segue a regra.
export const STORE_PLAN_LINK_LABEL = 'Ver meu plano';

export function planLinkLabel(webLabel, storeApp = isNativeStoreApp()) {
  return storeApp ? STORE_PLAN_LINK_LABEL : webLabel;
}

// iPhone (App Store, diretrizes 3.1.1 e 3.1.3): o Pro so se compra no site e nao existe
// compra pela Apple, entao o app do iPhone nao mostra plano, Pro, comparacao, cota que
// empurra para o Pro nem caminho para a tela de plano. Quem ja e Pro usa os recursos
// normalmente. Android e site seguem exatamente como antes. Toda tela que fala de plano
// passa por aqui (o teste iosPlanVisibility.test.jsx varre o codigo).
export function hidesPlans() {
  return isIosInstallerApp();
}

// Telas de plano que o iPhone nao abre nem por link direto.
export const IOS_HIDDEN_PATHS = ['/subscription'];

export function isIosHiddenPath(pathname, ios = hidesPlans()) {
  return ios && IOS_HIDDEN_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

// O backend responde aos limites do plano Gratis com upgrade_required e um texto que
// cita o plano. No iPhone o app troca esse texto por um equivalente sem plano.
const IOS_LIMIT_MESSAGES = {
  FREE_CLIENT_LIMIT: 'Você atingiu o limite de clientes cadastrados. Edite ou exclua um cliente para cadastrar outro.',
  FREE_INTEREST_LIMIT: 'Você atingiu o limite de novos interesses deste mês. Os contatos já conquistados continuam liberados.',
  FREE_BUDGET_LIMIT: 'Você atingiu o limite de novos orçamentos deste mês. Seus orçamentos atuais continuam disponíveis.',
  FREE_PORTFOLIO_LIMIT: 'Você atingiu o limite de fotos do portfólio. Remova uma foto para adicionar outra.',
  FREE_AVAILABILITY_LIMIT: 'Você atingiu o limite de horários futuros. Exclua um horário para adicionar outro.',
  PDF_BRANDING_PRO_REQUIRED: 'A personalização do PDF não está disponível nesta conta.',
  PRO_MULTI_ENVIRONMENT_REQUIRED: 'Orçamentos com vários ambientes não estão disponíveis nesta conta.',
};

export function iosPlanLimitMessage(code) {
  return IOS_LIMIT_MESSAGES[code] || 'Este recurso não está disponível nesta conta.';
}

// Resposta de erro do backend como o app recebe (error.response.data).
export function iosSafePlanError(data, ios = hidesPlans()) {
  if (!ios || !data || data.upgrade_required !== true) return data;
  return { ...data, error: iosPlanLimitMessage(data.code) };
}

function plainText(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// Avisos de pagamento, assinatura e plano gravados pelo backend (ex.: "Pagamento
// confirmado", "Assinatura atualizada pelo administrador").
const billingTitles = new Set([
  'assinatura atualizada pelo administrador',
  'pagamento confirmado',
  'pagamento confirmado pelo administrador',
  'pagamento atualizado pelo administrador',
  'pagamento revertido',
  'plano alterado',
]);

export function isPlanNotification(item) {
  const path = String(item?.action_path || '').split(/[?#]/, 1)[0];
  if (isIosHiddenPath(path, true) || ['billing', 'subscription', 'subscription_payment'].includes(item?.type)) return true;
  if (/^\/(agenda|budgets|opportunities|reviews)(\/|$)/.test(path)) return false;

  const title = plainText(item?.title);
  const text = `${title} ${plainText(item?.message)}`;
  return billingTitles.has(title)
    || /\b(?:planos? (?:instalarpro |do instalarpro )?(?:pro|gratis)|assinatura (?:do instalarpro|pro)|assine (?:o )?(?:instalarpro )?pro|upgrade (?:para o? ?)?pro|ativar (?:o )?pro)\b/.test(text);
}

export function visibleNotifications(items, ios = hidesPlans()) {
  return ios && Array.isArray(items) ? items.filter((item) => !isPlanNotification(item)) : items;
}

// Quadro "Patrocinado" do Inicio (cadastrado pelo ADM): no iPhone some o anuncio que leva ao
// proprio site, onde o Pro e vendido, ou que fala de plano. Anuncio de parceiro continua.
function linksToOwnSite(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'instalarpro.com.br' || host.endsWith('.instalarpro.com.br');
  } catch {
    return false;
  }
}

export function isPlanAd(ad) {
  const text = [ad?.title, ad?.description, ad?.cta_label].filter(Boolean).join(' ');
  return linksToOwnSite(ad?.link_url)
    || /\bPro\b/.test(text)
    || /\b(planos?|assinatura|assinaturas|assine|assinar|upgrade)\b/.test(plainText(text));
}

export function visibleDashboardAds(ads, ios = hidesPlans()) {
  return ios ? ads.filter((ad) => !isPlanAd(ad)) : ads;
}
