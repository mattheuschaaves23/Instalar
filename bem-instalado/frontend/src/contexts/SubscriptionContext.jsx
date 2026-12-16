import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { getAuthSessionVersion } from '../utils/safeStorage';
import { isPanelAccessError, panelListScope, readLastKnown } from '../utils/panelListCache';
import { loadPanelRead } from '../utils/panelReads';

const PATH = '/subscriptions';
const RETRY_DELAYS_MS = [2000, 5000, 15_000, 30_000];

const FREE_ACCESS = {
  plan: 'free',
  plan_label: 'InstalarPro Grátis',
  is_pro: false,
  can_use_app: true,
  can_use_premium: false,
  access_mode: 'free',
  limits: {
    monthly_interests: 5,
    clients: 15,
    monthly_budgets: 5,
    environments_per_budget: 1,
    portfolio_photos: 3,
    availability_slots: 3,
  },
  usage: {
    monthly_interests: 0,
    clients: 0,
    monthly_budgets: 0,
    portfolio_photos: 0,
    availability_slots: 0,
  },
  remaining: {
    monthly_interests: 5,
    clients: 15,
    monthly_budgets: 5,
    environments_per_budget: 1,
    portfolio_photos: 3,
    availability_slots: 3,
  },
  features: {
    advanced_dashboard: false,
    advanced_reviews: false,
    multi_environment_budgets: false,
    installment_budgets: true,
    custom_pdf_branding: false,
    custom_accent: false,
    compact_density: false,
  },
};

// Enquanto o servidor nao respondeu nao se sabe o plano: sem cotas nem recursos, e as telas
// usam `planUnknown` para nao escrever "Gratis" para quem paga o Pro.
const UNKNOWN_ACCESS = {
  plan: null, plan_label: '', is_pro: false, can_use_app: true, can_use_premium: false, access_mode: null,
  limits: {}, usage: {}, remaining: {}, features: {},
};

const SubscriptionContext = createContext({
  subscription: null,
  planAccess: FREE_ACCESS,
  isPro: false,
  planUnknown: false,
  loading: false,
  error: '',
  refreshSubscription: async () => null,
});

// O que a tela precisa para abrir igual na proxima visita. Pagamento e link de checkout ficam fora.
function rememberedPlan(data) {
  const { plan, access_mode, expires_at, pricing, payment_mode, plan_access, offer_preview: offer } = data || {};
  return {
    plan, access_mode, expires_at, pricing, payment_mode, plan_access,
    offer_preview: offer ? { ...offer, checkout_available: false, destination_check_available: false,
      managed_trial: offer.managed_trial ? { ...offer.managed_trial, checkout_url: null } : offer.managed_trial } : offer,
  };
}

function lastKnownPlan(scope) {
  const saved = readLastKnown(PATH, scope);
  if (!saved?.plan_access) return null;
  return saved.plan_access.is_pro && saved.expires_at && Date.parse(saved.expires_at) <= Date.now() ? null : saved;
}

export function SubscriptionProvider({ children }) {
  const { user } = useAuth();
  const isInstaller = user?.account_type === 'installer' || Boolean(user?.is_admin);
  // Conta com e-mail por confirmar nao tem escopo de cache, mas o estado tambem e por sessao e conta.
  const session = isInstaller && user?.id ? `${getAuthSessionVersion()}:${user.id}` : null;
  const scope = isInstaller ? panelListScope(user) : null;
  const lastKnown = useMemo(() => lastKnownPlan(scope), [scope]);
  const [state, setState] = useState(null);
  const requestId = useRef(0);
  const current = session && state?.session === session ? state : null;
  const subscription = current?.data ?? (current?.denied ? null : lastKnown);

  const load = useCallback(async (force) => {
    const id = ++requestId.current;
    if (!session) return null;
    const update = (change) => setState((prior) => ({
      ...(prior?.session === session ? prior : { session, data: null, failures: 0 }), ...change,
    }));
    update({ pending: true });
    try {
      const data = await loadPanelRead(PATH, scope, { force, remember: rememberedPlan });
      if (requestId.current === id) update({ data, pending: false, denied: false, error: '', failures: 0 });
      return data;
    } catch (error) {
      if (requestId.current !== id) return null;
      const denied = isPanelAccessError(error);
      setState((prior) => ({
        session,
        data: denied || prior?.session !== session ? null : prior.data,
        pending: false,
        denied,
        error: error?.response?.data?.error || 'Não foi possível carregar o seu plano.',
        failures: (prior?.session === session ? prior.failures || 0 : 0) + 1,
      }));
      return null;
    }
  }, [scope, session]);

  useEffect(() => {
    void load(false);
    return () => { requestId.current += 1; };
  }, [load]);

  // Falha de rede se resolve sozinha: tenta de novo em vez de esperar a pessoa recarregar a pagina.
  const retryDelay = current?.error && !current.pending && !current.denied ? RETRY_DELAYS_MS[current.failures - 1] : undefined;
  useEffect(() => {
    if (retryDelay === undefined) return undefined;
    const timer = window.setTimeout(() => { void load(true); }, retryDelay);
    return () => window.clearTimeout(timer);
  }, [load, retryDelay]);

  const refreshSubscription = useCallback(() => load(true), [load]);

  const planUnknown = Boolean(session) && !subscription;
  const planAccess = useMemo(() => {
    if (planUnknown) return UNKNOWN_ACCESS;
    return subscription?.plan_access || { ...FREE_ACCESS, plan: subscription?.plan || FREE_ACCESS.plan };
  }, [planUnknown, subscription]);
  const loading = planUnknown && !current?.error;
  const error = current?.error || '';

  const value = useMemo(() => ({
    subscription,
    planAccess,
    isPro: Boolean(planAccess.is_pro),
    planUnknown,
    loading,
    error,
    refreshSubscription,
  }), [error, loading, planAccess, planUnknown, refreshSubscription, subscription]);

  return (
    <SubscriptionContext.Provider value={value}>
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscription() {
  return useContext(SubscriptionContext);
}

export { FREE_ACCESS };
