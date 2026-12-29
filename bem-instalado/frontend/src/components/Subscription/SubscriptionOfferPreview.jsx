import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../services/api';
import { formatCurrency } from '../../utils/formatters';
import Icone from '../Layout/Icone';

const DESTINATION_STATUS = {
  approved: 'Cadastro aprovado no Asaas. A carteira de destino ainda não foi conferida.',
  verified_destination: 'Carteira de destino conferida e cadastro aprovado.',
  wrong_destination: 'A chave não pertence à carteira de destino configurada.',
  not_approved: 'Asaas encontrou a conta, mas o cadastro ainda não consta como aprovado.',
  not_configured: 'A chave da conta de destino não está configurada neste ambiente.',
  verification_failed: 'Não foi possível verificar a conta no Asaas.',
};
const TRIAL_STATUS = {
  pending: 'Aguardando a confirmação da assinatura no Asaas.',
  trial: 'Seu período de teste está ativo.',
  paid: 'Cobrança de teste confirmada pelo Asaas.',
  unpaid: 'Nenhuma cobrança confirmada para o período atual.',
  cancelled: 'Recorrência cancelada no Asaas.',
  abandoned: 'Checkout encerrado sem adesão. Fale com o suporte para uma nova tentativa.',
  review: 'Os dados da assinatura precisam ser conferidos. Fale com o suporte.',
};
const RETURN_RETRY_MS = [4000, 10000];

function trustedCheckoutUrl(raw, isProduction) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  const origin = isProduction ? 'https://asaas.com' : 'https://sandbox.asaas.com';
  const id = url.searchParams.get('id');
  if (url.origin !== origin || url.pathname !== '/checkoutSession/show' ||
      url.username || url.password || !/^[a-zA-Z0-9_-]{1,120}$/.test(id || '')) return null;
  return `${origin}/checkoutSession/show?id=${id}`;
}

function displayDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)
    ? value.split('-').reverse().join('/') : null;
}

function validatedCheckout(data, isProduction) {
  const url = trustedCheckoutUrl(data?.url, isProduction);
  const firstCharge = displayDate(data?.first_charge_on);
  if (!url || !firstCharge || !Number.isFinite(data?.amount)) {
    throw new Error('Checkout do Asaas inválido.');
  }
  return { url, firstCharge, amount: data.amount };
}

function openCheckout(url) {
  window.location.assign(url);
}

function isProviderUnavailable(error) {
  return [502, 503, 504].includes(error.response?.status) || Boolean(error.request && !error.response);
}

function PlanChoice({ plan, selected, onChange, offer }) {
  const annual = plan === 'yearly';
  const option = offer.options[plan];
  return (
    <label className={`tl-cartao pl-plano${selected ? ' pl-plano--pro' : ''}`}>
      <span className="pl-plano-topo">
        <input type="radio" name="trial-plan" value={plan} checked={selected} onChange={() => onChange(plan)} />
        <span className="pl-plano-nome">{annual ? 'Pro anual' : 'Pro mensal'}</span>
        {annual && <span className="pl-etiqueta pl-etiqueta--destaque">{offer.annual_discount_percent}% de desconto</span>}
      </span>
      <span className="pl-preco">
        <strong>{formatCurrency(option.amount)}</strong> <span>{annual ? 'por ano' : 'por mês'}</span>
      </span>
      <span className="pl-descricao">{annual
        ? `Uma cobrança anual. Economize ${formatCurrency(option.savings)} em relação a 12 mensalidades.`
        : 'Uma cobrança por mês, depois do teste.'}</span>
    </label>
  );
}

export default function SubscriptionOfferPreview({
  offer, isPro, features, canCancel, isCanceling, onCancel, onRefresh, checkoutReturnKey,
  navigateToCheckout = openCheckout,
}) {
  const { monthly, yearly } = offer.options;
  const [plan, setPlan] = useState('monthly');
  const [acceptedOffer, setAcceptedOffer] = useState(null);
  const [checkout, setCheckout] = useState(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [error, setError] = useState('');
  const [destination, setDestination] = useState('');
  const [checkingDestination, setCheckingDestination] = useState(false);
  const [checkingTrial, setCheckingTrial] = useState(false);
  const [returnRetry, setReturnRetry] = useState(null);
  const [mustRecheck, setMustRecheck] = useState(false);
  const checkedReturn = useRef(null);
  const redirected = useRef(null);
  const managedTrial = offer.managed_trial;
  const selfService = offer.self_service === true;
  const isProduction = offer.checkout_environment === 'production';
  const requireTerms = selfService || isProduction;
  const amount = plan === 'yearly' ? yearly.amount : monthly.amount;
  const consentKey = JSON.stringify([plan, amount, selfService, offer.checkout_environment, offer.consent_version, offer.first_charge_on, offer.trial_days]);
  const firstCharge = displayDate(offer.first_charge_on);
  const dueDate = displayDate(managedTrial?.first_due_on);
  const validTerms = !requireTerms || Boolean(firstCharge && offer.consent_version && Number.isFinite(amount) && amount > 0
    && (isProduction || offer.checkout_environment === 'sandbox'));
  const accepted = acceptedOffer === consentKey && validTerms;
  const canStart = !isPro && offer.checkout_available && !offer.previous_billing &&
    (!managedTrial || ['eligible', 'abandoned'].includes(managedTrial.state));
  const checkoutUrl = managedTrial?.state === 'pending' && (!selfService || isProduction || offer.checkout_environment === 'sandbox')
    ? trustedCheckoutUrl(managedTrial.checkout_url, isProduction)
    : null;

  // Só navegue se a oferta aceita continuar na tela quando a resposta chegar.
  useEffect(() => {
    if (!selfService || !checkout) return;
    if (!canStart || !accepted || checkout.consentKey !== consentKey) {
      setCheckout(null);
      setAcceptedOffer(null);
      return;
    }
    if (redirected.current === checkout.url) return;
    redirected.current = checkout.url;
    navigateToCheckout(checkout.url);
  }, [selfService, canStart, accepted, checkout, consentKey, navigateToCheckout]);

  useEffect(() => {
    if (!selfService || (!checkout && !checkoutUrl)) return undefined;
    function resume(event) {
      if (!event.persisted) return;
      setCheckout(null);
      setAcceptedOffer(null);
      void onRefresh();
    }
    window.addEventListener('pageshow', resume);
    return () => window.removeEventListener('pageshow', resume);
  }, [selfService, checkout, checkoutUrl, onRefresh]);

  function choosePlan(next) {
    setPlan(next);
    setAcceptedOffer(null);
  }

  // Uma falha de comunicação não diz se o Asaas já recebeu o pedido. Só releia
  // o estado do servidor; nunca repita automaticamente a criação do checkout.
  async function recoverCheckout() {
    setMustRecheck(true);
    setCheckoutBusy(true);
    setError('');
    try {
      const current = await onRefresh?.();
      if (!current?.offer_preview) return;
      setMustRecheck(false);
      if (current.offer_preview.checkout_available) {
        setError('Não foi possível abrir o Asaas. Confira as condições antes de tentar novamente.');
      }
    } catch {
      // A ação disponível continua sendo apenas conferir a tentativa.
    } finally {
      setCheckoutBusy(false);
    }
  }

  async function prepareCheckout(event) {
    event.preventDefault();
    if (!canStart || !accepted || checkoutBusy || checkout || mustRecheck) return;
    setError('');
    setCheckoutBusy(true);
    try {
      const terms = requireTerms ? { consent_version: offer.consent_version, amount_cents: Math.round(amount * 100), first_charge_on: offer.first_charge_on } : {};
      const { data } = await api.post('/subscriptions/trial-checkout', { plan, accepted, ...terms });
      if (requireTerms && (data?.first_charge_on !== offer.first_charge_on || data?.amount !== amount)) {
        setAcceptedOffer(null);
        setError('A data ou o preço mudou. Atualize a página e confira a assinatura antes de continuar.');
        return;
      }
      setCheckout({ ...validatedCheckout(data, isProduction), consentKey });
    } catch (requestError) {
      if (selfService) {
        setAcceptedOffer(null);
        if (isProviderUnavailable(requestError)) {
          await recoverCheckout();
          return;
        }
        if (requestError.response?.status === 409) await onRefresh?.();
      }
      setError(requestError.response?.data?.error || 'Não foi possível preparar o checkout no Asaas.');
    } finally {
      setCheckoutBusy(false);
    }
  }

  async function verifyDestination() {
    setDestination('');
    setCheckingDestination(true);
    try {
      const { data } = await api.get('/subscriptions/launch-status');
      setDestination(DESTINATION_STATUS[data?.destination] || DESTINATION_STATUS.verification_failed);
    } catch {
      setDestination(DESTINATION_STATUS.verification_failed);
    } finally {
      setCheckingDestination(false);
    }
  }

  const refreshTrial = useCallback(async () => {
    setError('');
    setCheckingTrial(true);
    try {
      await api.post('/subscriptions/managed-trial/refresh');
      await onRefresh();
    } catch (requestError) {
      if (selfService && isProviderUnavailable(requestError)) {
        const current = await onRefresh();
        if (current && current.offer_preview?.managed_trial?.state !== 'pending') return;
        setError('Ainda não foi possível confirmar no Asaas. Confira o status em instantes.');
        return;
      }
      setError(requestError.response?.data?.error || 'Não foi possível conferir o status no Asaas.');
    } finally {
      setCheckingTrial(false);
    }
  }, [onRefresh, selfService]);

  useEffect(() => {
    if (!checkoutReturnKey || checkedReturn.current === checkoutReturnKey || managedTrial?.state !== 'pending') return;
    checkedReturn.current = checkoutReturnKey;
    if (selfService) setReturnRetry(0);
    if (!checkingTrial) void refreshTrial();
  }, [checkoutReturnKey, managedTrial?.state, checkingTrial, refreshTrial, selfService]);

  // A URL de retorno já foi limpa. Espere a consulta em curso e pare após
  // duas novas conferências, ao sair da tela ou se a situação mudar.
  useEffect(() => {
    if (returnRetry === null) return undefined;
    if (!selfService || isCanceling || managedTrial?.state !== 'pending') {
      setReturnRetry(null);
      return undefined;
    }
    if (checkingTrial) return undefined;
    const timer = window.setTimeout(() => {
      setReturnRetry(returnRetry + 1 < RETURN_RETRY_MS.length ? returnRetry + 1 : null);
      void refreshTrial();
    }, RETURN_RETRY_MS[returnRetry]);
    return () => window.clearTimeout(timer);
  }, [returnRetry, selfService, isCanceling, managedTrial?.state, checkingTrial, refreshTrial]);

  const statusTitle = selfService ? 'Status da assinatura' : 'Status da assinatura de teste';
  const statusSection = managedTrial && managedTrial.state !== 'eligible' && !(selfService && canStart) ? (
    <section className="tl-cartao pl-adesao" aria-label={statusTitle}>
      <h2 className="tl-bloco-titulo">{statusTitle}</h2>
      {selfService && !isProduction && <strong>Simulação · sem cobrança real</strong>}
      <p role="status">{isProduction && managedTrial.state === 'paid'
        ? 'Cobrança confirmada pelo Asaas.'
        : selfService && managedTrial.state === 'review'
        ? 'Sua assinatura está em análise. O acesso Pro ainda não foi liberado. Fale com o suporte.'
        : TRIAL_STATUS[managedTrial.state] || TRIAL_STATUS.pending}</p>
      {selfService && managedTrial.state === 'cancelled' ? (
        <p>Se não reconhece o cancelamento, <a href="/support">fale com o suporte</a>.</p>
      ) : dueDate ? <p>Primeiro vencimento: {dueDate}.</p> : null}
      {checkoutUrl && !checkingTrial && returnRetry === null ? <a href={checkoutUrl} rel="noreferrer" className="tl-botao tl-botao--primario">Continuar no Asaas</a> : null}
      <button type="button" className="tl-botao" disabled={checkingTrial || isCanceling || returnRetry !== null} onClick={refreshTrial}>
        {checkingTrial || returnRetry !== null ? 'Conferindo...' : 'Conferir status no Asaas'}
      </button>
      {canCancel && !isPro ? (
        <button type="button" className="tl-botao" disabled={isCanceling || checkingTrial} onClick={onCancel}>
          {isCanceling ? 'Cancelando...' : 'Cancelar assinatura'}
        </button>
      ) : null}
      {error && !canStart ? <p role="alert">{error}</p> : null}
    </section>
  ) : null;

  return (
    <>
      {selfService && canStart && mustRecheck && (
        <section className="tl-cartao pl-adesao">
          <p role="status">{checkoutBusy ? 'Conferindo sua última tentativa...' : 'Ainda não foi possível conferir a tentativa anterior.'}</p>
          <button type="button" className="tl-botao" disabled={checkoutBusy} onClick={recoverCheckout}>Conferir tentativa</button>
        </section>
      )}
      {selfService && canStart && !mustRecheck && (
        <form className="pl-adesao pl-assinar" onSubmit={prepareCheckout}>
          {managedTrial?.state === 'abandoned' && <p role="status">A tentativa anterior foi encerrada. Você pode tentar novamente.</p>}
          {!isProduction && <strong className="tl-status" data-tom="atencao">Simulação · sem cobrança real</strong>}
          <fieldset disabled={checkoutBusy || Boolean(checkout)}>
            <legend>Escolha seu plano</legend>
            <div className="pl-planos">
              {['monthly', 'yearly'].map((key) => (
                <PlanChoice key={key} plan={key} offer={offer} selected={plan === key} onChange={choosePlan} />
              ))}
            </div>
          </fieldset>
          <div className="tl-cartao pl-adesao pl-condicoes">
            <h2 className="tl-bloco-titulo">{offer.trial_days} dias grátis</h2>
            <p className="pl-descricao">{isProduction
              ? 'Use o e-mail desta conta e seu próprio CPF. O teste é limitado a um por CPF. Os dias grátis começam após a confirmação do cartão de crédito no Asaas.'
              : 'Use o e-mail da conta de teste do InstalarPro e somente CPF e cartão fictícios no Asaas.'}</p>
            {validTerms ? (
              <>
                <p><strong>{isProduction ? 'Primeira cobrança' : 'Primeira cobrança simulada'}: {firstCharge}.</strong> {isProduction && 'Cancele antes dessa data em Assinatura para não ser cobrado.'}</p>
                <label>
                  <input type="checkbox" checked={accepted} disabled={checkoutBusy || Boolean(checkout)}
                    onChange={(event) => setAcceptedOffer(event.target.checked ? consentKey : null)} />
                  {isProduction
                    ? `Autorizo a cobrança recorrente de ${formatCurrency(amount)} ${plan === 'yearly' ? 'por ano' : 'por mês'} após os ${offer.trial_days} dias grátis, se eu não cancelar antes.`
                    : `Entendi que vou simular a assinatura de ${formatCurrency(amount)} ${plan === 'yearly' ? 'por ano' : 'por mês'} e não devo usar dados reais.`}
                </label>
                {checkout && checkout.consentKey === consentKey ? (
                  <a className="tl-botao tl-botao--primario" href={checkout.url} rel="noreferrer">Continuar no Asaas</a>
                ) : (
                  <button className="tl-botao tl-botao--primario" disabled={!accepted || checkoutBusy || Boolean(checkout)} type="submit">
                    {checkoutBusy ? 'Abrindo o Asaas...' : isProduction ? `Começar ${offer.trial_days} dias grátis` : 'Simular assinatura no Asaas'}
                  </button>
                )}
              </>
            ) : <p role="alert">Não foi possível conferir as condições. Atualize a página.</p>}
            {error ? <p role="alert">{error}</p> : null}
            <p className="tl-apoio">
              BEM INSTALADO HOME DECOR LTDA · CNPJ 55.445.091/0001-60 ·{' '}
              <a href="/termos" target="_blank" rel="noopener noreferrer">Termos de Uso</a>
              {' · '}<a href="/privacidade" target="_blank" rel="noopener noreferrer">Privacidade e contato</a>
            </p>
          </div>
        </form>
      )}
      {selfService && !isPro && !canStart && !statusSection && (
        <section className="tl-cartao pl-oferta">
          <p>{offer.previous_billing
            ? 'Já existe uma assinatura ou cobrança anterior. Confira a situação com o suporte antes de contratar novamente.'
            : 'A contratação ainda não está disponível para sua conta.'}</p>
        </section>
      )}
      {isPro || selfService ? null : <>
      <section className="tl-cartao pl-oferta">
        <div>
          <h2 className="tl-bloco-titulo">{offer.trial_days} dias grátis</h2>
          <p className="pl-descricao">
            O teste começa depois de cadastrar e validar um cartão de crédito no Asaas.
            A primeira cobrança só acontece depois dos {offer.trial_days} dias se você não cancelar.
          </p>
        </div>
        <p className="tl-apoio">
          {offer.previous_billing
            ? 'Já existe uma assinatura ou cobrança anterior. Confira a situação com o suporte antes de contratar novamente.'
            : isProduction
            ? <><strong>Piloto de produção.</strong> {offer.checkout_available ? 'Use um cartão real. A assinatura poderá ser cobrada após o teste.' : 'Novas adesões estão pausadas para sua conta.'}</>
            : offer.checkout_available || managedTrial
            ? <><strong>Modo de teste.</strong> Use somente o cartão fictício do Asaas. Não é feita cobrança real.</>
            : <><strong>Novos planos em preparação.</strong> A contratação ainda não está disponível.</>}
        </p>
      </section>

      <section className="pl-planos" aria-label="Opções de assinatura Pro">
        <article className="tl-cartao pl-plano">
          <h2 className="pl-plano-nome">Pro mensal</h2>
          <p className="pl-preco">
            <strong>{formatCurrency(monthly.amount)}</strong> <span>por mês</span>
          </p>
          <p className="pl-descricao">Uma cobrança por mês, depois do teste.</p>
        </article>
        <article className="tl-cartao pl-plano pl-plano--pro">
          <div className="pl-plano-topo">
            <h2 className="pl-plano-nome">Pro anual</h2>
            <span className="pl-etiqueta pl-etiqueta--destaque">{offer.annual_discount_percent}% de desconto</span>
          </div>
          <p className="pl-preco">
            <strong>{formatCurrency(yearly.amount)}</strong> <span>por ano</span>
          </p>
          <p className="pl-descricao">Uma cobrança anual. Você economiza {formatCurrency(yearly.savings)} em relação a 12 mensalidades.</p>
        </article>
      </section>

      {canStart ? (
        <form className="tl-cartao pl-adesao" onSubmit={prepareCheckout}>
          <fieldset disabled={checkoutBusy || Boolean(checkout)}>
            <legend>{isProduction ? 'Escolha o plano do piloto' : 'Escolha um plano para testar'}</legend>
            <label>
              <input checked={plan === 'monthly'} name="trial-plan" onChange={() => choosePlan('monthly')} type="radio" />
              Mensal — {formatCurrency(monthly.amount)}
            </label>
            <label>
              <input checked={plan === 'yearly'} name="trial-plan" onChange={() => choosePlan('yearly')} type="radio" />
              Anual — {formatCurrency(yearly.amount)}
            </label>
            <label>
              <input checked={accepted} disabled={isProduction && !firstCharge}
                onChange={(event) => setAcceptedOffer(event.target.checked ? consentKey : null)} type="checkbox" />
              {isProduction
                ? `Autorizo a cobrança recorrente de ${formatCurrency(amount)} ${plan === 'yearly' ? 'por ano' : 'por mês'} após os 7 dias grátis, se eu não cancelar antes.`
                : 'Entendi que este checkout é só para teste e não devo usar um cartão real.'}
            </label>
          </fieldset>
          {isProduction && <p className="tl-apoio">
            <strong>{firstCharge ? `Primeira cobrança: ${firstCharge}. ` : 'Data indisponível. Atualize a página. '}</strong>
            BEM INSTALADO HOME DECOR LTDA · CNPJ 55.445.091/0001-60. Cancele em Assinatura antes da primeira cobrança.
            {' '}<a href="/termos" target="_blank" rel="noopener noreferrer">Termos de Uso</a>
            {' · '}<a href="/privacidade" target="_blank" rel="noopener noreferrer">Privacidade e contato</a>
          </p>}
          {checkout ? (
            <>
              <p role="status">{isProduction ? 'Primeira cobrança prevista:' : 'Primeira cobrança de teste:'} {formatCurrency(checkout.amount)} em {checkout.firstCharge}.</p>
              <a className="tl-botao tl-botao--primario" href={checkout.url}>{isProduction ? 'Continuar para o checkout do Asaas' : 'Abrir checkout de teste no Asaas'}</a>
            </>
          ) : (
            <button className="tl-botao tl-botao--primario" disabled={!accepted || checkoutBusy} type="submit">
              {checkoutBusy ? 'Preparando...' : isProduction ? 'Preparar checkout no Asaas' : 'Preparar checkout de teste'}
            </button>
          )}
          {error ? <p role="alert">{error}</p> : null}
        </form>
      ) : null}
      </>}

      {statusSection}

      {isPro ? null : <section className="tl-cartao pl-incluido">
        <h2 className="tl-bloco-titulo">O que está incluído no Pro</h2>
        <ul className="pl-itens">
          {features.map((feature) => <li key={feature}><Icone nome="certo" tamanho={18} /><span>{feature}</span></li>)}
        </ul>
        {!selfService && <p className="tl-apoio">
          Quem já está no Grátis também pode iniciar os {offer.trial_days} dias quando a oferta estiver disponível.
          Sem aceitar as condições e cadastrar um cartão, não haverá cobrança.
        </p>}
      </section>}

      {offer.destination_check_available ? (
        <section className="tl-cartao pl-adesao">
          <h2 className="tl-bloco-titulo">Conta de recebimento</h2>
          <p>Verifique o cadastro no Asaas sem habilitar cobranças.</p>
          <button className="tl-botao" disabled={checkingDestination} onClick={verifyDestination} type="button">
            {checkingDestination ? 'Verificando...' : 'Verificar conta Asaas'}
          </button>
          {destination ? <p role="status">{destination}</p> : null}
        </section>
      ) : null}
    </>
  );
}
