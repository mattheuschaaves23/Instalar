import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router';
import api from '../../services/api';
import { useConfirm } from '../../contexts/ConfirmContext';
import { useSubscription } from '../../contexts/SubscriptionContext';
import { formatCurrency, formatDateTime, formatStatusLabel } from '../../utils/formatters';
import { isNativeStoreApp } from '../../utils/nativePlatform';
import Icone from '../Layout/Icone';
import SubscriptionOfferPreview from './SubscriptionOfferPreview';
import './Subscription.css';
import './Planos.css';

const FREE_ITEMS = [
  '5 interesses por mês',
  '15 clientes ativos',
  '5 orçamentos por mês',
  'Parcelamento em até 12x',
  'Agenda e suporte essenciais',
];

const PRO_ITEMS = [
  'Interesses, clientes e orçamentos ilimitados',
  'Link para receber pedidos direto dos seus clientes',
  'Orçamentos com vários ambientes',
  'PDF profissional com a sua marca',
  'Dashboard comercial e análises avançadas',
  'Mais fotos, horários e personalização',
];

function safePaymentView(value) {
  if (!value) return null;

  return {
    payment: value.payment
      ? {
          external_id: value.payment.external_id,
          amount: value.payment.amount,
          status: value.payment.status,
          method: value.payment.method,
          created_at: value.payment.created_at,
        }
      : null,
    ticketUrl: value.ticketUrl || '',
    expirationDate: value.expirationDate || null,
    automaticConfirmation: Boolean(value.automaticConfirmation),
  };
}

function FeatureList({ items }) {
  return (
    <ul className="pl-itens">
      {items.map((item) => (
        <li key={item}>
          <Icone nome="certo" tamanho={18} />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function UsageMeter({ label, limit, used }) {
  const normalizedUsed = Number(used || 0);
  const normalizedLimit = limit === null ? null : Math.max(1, Number(limit || 1));
  const percent = normalizedLimit === null
    ? 18
    : Math.min(100, Math.round((normalizedUsed / normalizedLimit) * 100));
  const noLimite = normalizedLimit !== null && normalizedUsed >= normalizedLimit;
  const acimaDoLimite = normalizedLimit !== null && normalizedUsed > normalizedLimit;

  return (
    <li className="pl-uso-item" data-limite={noLimite ? 'sim' : undefined}>
      <div className="pl-uso-linha">
        <span>{label}</span>
        <strong>
          {normalizedUsed}
          <small> / {normalizedLimit === null ? 'sem limite' : normalizedLimit}</small>
        </strong>
      </div>
      <div
        aria-label={`${label}: ${percent}% utilizado`}
        className="pl-uso-trilho"
        role="progressbar"
        aria-valuemax={normalizedLimit || 100}
        aria-valuemin="0"
        aria-valuenow={normalizedUsed}
      >
        <i style={{ width: `${percent}%` }} />
      </div>
      {acimaDoLimite
        ? <p className="tl-status pl-uso-aviso" data-tom="atencao"><Icone nome="aviso" tamanho={16} />Acima do limite do plano. O que já existe continua; não dá para adicionar.</p>
        : noLimite ? <p className="tl-status" data-tom="atencao"><Icone nome="aviso" tamanho={16} />Limite do plano atingido</p> : null}
    </li>
  );
}

// Medidor da tela de oferta de teste (marcacao antiga, usada so nela).
function LegacyUsageMeter({ label, limit, used }) {
  const normalizedUsed = Number(used || 0);
  const normalizedLimit = limit === null ? null : Math.max(1, Number(limit || 1));
  const percent = normalizedLimit === null
    ? 18
    : Math.min(100, Math.round((normalizedUsed / normalizedLimit) * 100));

  return (
    <article className="subscription-v3-usage-item">
      <div>
        <span>{label}</span>
        <strong>
          {normalizedUsed}
          <small> / {normalizedLimit === null ? 'sem limite' : normalizedLimit}</small>
        </strong>
      </div>
      <div
        aria-label={`${label}: ${percent}% utilizado`}
        className="subscription-v3-usage-track"
        role="progressbar"
        aria-valuemax={normalizedLimit || 100}
        aria-valuemin="0"
        aria-valuenow={normalizedUsed}
      >
        <i style={{ '--subscription-progress': `${percent}%` }} />
      </div>
    </article>
  );
}

export default function Subscription() {
  const confirm = useConfirm();
  const isStoreApp = isNativeStoreApp();
  const {
    subscription: contextSubscription,
    planAccess,
    isPro,
    refreshSubscription,
  } = useSubscription();
  const [subscription, setSubscription] = useState(contextSubscription);
  const [payment, setPayment] = useState(safePaymentView(contextSubscription?.pending_payment));
  const [isPaying, setIsPaying] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [isCanceling, setIsCanceling] = useState(false);
  const [paymentNeedsProfile, setPaymentNeedsProfile] = useState(false);
  const [showPaymentDetails, setShowPaymentDetails] = useState(false);
  const offerPreview = isStoreApp ? null : subscription?.offer_preview;

  const loadSubscription = useCallback(async () => {
    const response = await api.get('/subscriptions');
    setSubscription(response.data);
    setPayment(safePaymentView(response.data.pending_payment));
    await refreshSubscription();
    return response.data;
  }, [refreshSubscription]);

  useEffect(() => {
    if (contextSubscription) {
      setSubscription(contextSubscription);
      setPayment((current) => current || safePaymentView(contextSubscription.pending_payment));
    }
  }, [contextSubscription]);

  useEffect(() => {
    loadSubscription().catch((error) => {
      toast.error(error.response?.data?.error || 'Não foi possível carregar os planos.');
    });
  }, [loadSubscription]);

  const syncPaymentStatus = useCallback(async (externalId, silent = false) => {
    if (!externalId) return;

    try {
      const response = await api.get(`/subscriptions/payment/${externalId}`);
      if (response.data.payment) setPayment(safePaymentView(response.data));

      if (response.data.status === 'paid') {
        toast.success('Pagamento confirmado. O plano Pro foi ativado.');
        setPayment(null);
        setShowPaymentDetails(false);
        await loadSubscription();
      } else if (!silent) {
        toast('Pagamento ainda está sendo processado.');
      }
    } catch (error) {
      if (!silent) {
        toast.error(error.response?.data?.error || 'Não foi possível consultar o pagamento.');
      }
    }
  }, [loadSubscription]);

  useEffect(() => {
    if (
      isStoreApp
      || !payment?.automaticConfirmation
      || payment?.payment?.status !== 'pending'
      || !payment?.payment?.external_id
    ) {
      return undefined;
    }

    const interval = window.setInterval(
      () => syncPaymentStatus(payment.payment.external_id, true),
      20000
    );
    return () => window.clearInterval(interval);
  }, [isStoreApp, payment, syncPaymentStatus]);

  const handlePay = async () => {
    if (isStoreApp || isPro || offerPreview) return;

    if (payment?.ticketUrl && payment?.payment?.status === 'pending') {
      window.location.assign(payment.ticketUrl);
      return;
    }

    if (subscription?.payment_mode === 'disabled') {
      toast.error(subscription?.payment_notice || 'Pagamento temporariamente indisponível.');
      return;
    }

    try {
      setIsPaying(true);
      const response = await api.post('/subscriptions/pay');
      const nextPayment = safePaymentView(response.data);
      setPayment(nextPayment);
      setPaymentNeedsProfile(false);
      toast.success('Ambiente seguro de pagamento aberto.');

      if (nextPayment?.ticketUrl) {
        window.location.assign(nextPayment.ticketUrl);
      } else {
        setShowPaymentDetails(true);
      }
    } catch (error) {
      const code = error.response?.data?.code;
      setPaymentNeedsProfile([
        'PAYMENT_CUSTOMER_REQUIRED',
        'PAYMENT_CUSTOMER_NAME_REQUIRED',
        'PAYMENT_CUSTOMER_DOCUMENT_REQUIRED',
      ].includes(code));
      toast.error(error.response?.data?.error || 'Não foi possível abrir o pagamento.');
    } finally {
      setIsPaying(false);
    }
  };

  const handleCancel = async () => {
    const managedTrial = offerPreview?.managed_trial;
    const accepted = await confirm({
      title: managedTrial ? 'Cancelar assinatura?' : 'Voltar para o plano Grátis?',
      message: managedTrial
        ? 'O teste não continuará e a recorrência será encerrada no Asaas. Se já houver um período pago, o acesso segue até o fim desse período.'
        : 'A recorrência será cancelada. Seus clientes, orçamentos e demais dados não serão apagados.',
      confirmText: managedTrial ? 'Cancelar recorrência' : 'Voltar para o Grátis',
      cancelText: managedTrial ? 'Manter recorrência' : 'Manter o Pro',
    });
    if (!accepted) return;

    try {
      setIsCanceling(true);
      const response = await api.delete(managedTrial ? '/subscriptions?managed_trial=1' : '/subscriptions');
      toast.success(response.data?.message || 'Plano Grátis ativado.');
      setPayment(null);
      setShowPaymentDetails(false);
      await loadSubscription();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Não foi possível cancelar agora.');
    } finally {
      setIsCanceling(false);
    }
  };

  const handleCheck = async () => {
    try {
      setIsChecking(true);
      await syncPaymentStatus(payment?.payment?.external_id);
    } finally {
      setIsChecking(false);
    }
  };

  const usageRows = [
    ['Interesses neste mês', planAccess.usage?.monthly_interests, planAccess.limits?.monthly_interests],
    ['Clientes ativos', planAccess.usage?.clients, planAccess.limits?.clients],
    ['Orçamentos neste mês', planAccess.usage?.monthly_budgets, planAccess.limits?.monthly_budgets],
    ['Fotos no portfólio', planAccess.usage?.portfolio_photos, planAccess.limits?.portfolio_photos],
    ['Horários futuros', planAccess.usage?.availability_slots, planAccess.limits?.availability_slots],
  ];
  const pricing = subscription?.pricing || { amount: 49.9, period: 'mês' };
  const currentPaymentIsPending = payment?.payment?.status === 'pending';

  const pendingSection = !isStoreApp && currentPaymentIsPending ? (
    <section className="subscription-v3-pending">
      <button
        aria-expanded={showPaymentDetails}
        className="subscription-v3-pending-toggle"
        onClick={() => setShowPaymentDetails((current) => !current)}
        type="button"
      >
        <span>
          <i aria-hidden="true" />
          {offerPreview ? 'Pagamento anterior em andamento' : 'Existe um pagamento em andamento'}
        </span>
        <strong>{showPaymentDetails ? 'Ocultar' : 'Ver detalhes'}</strong>
      </button>

      {showPaymentDetails ? (
        <div className="subscription-v3-pending-body">
          <div>
            <span>Valor</span>
            <strong>{formatCurrency(payment?.payment?.amount)}</strong>
          </div>
          <div>
            <span>Status</span>
            <strong>{formatStatusLabel(payment?.payment?.status)}</strong>
          </div>
          <div>
            <span>Validade</span>
            <strong>{payment.expirationDate ? formatDateTime(payment.expirationDate) : 'No ambiente de pagamento'}</strong>
          </div>
          <div className="subscription-v3-pending-actions">
            {payment.ticketUrl && !offerPreview ? (
              <a href={payment.ticketUrl} rel="noreferrer" target="_blank">
                Continuar pagamento
              </a>
            ) : null}
            <button disabled={isChecking} onClick={handleCheck} type="button">
              {isChecking ? 'Verificando...' : 'Verificar status'}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  ) : null;

  const usageSection = !isPro ? (
    <section aria-labelledby="pl-uso-titulo" className="tl-cartao pl-uso">
      <div className="pl-uso-topo">
        <h2 className="tl-bloco-titulo" id="pl-uso-titulo">Seu uso no plano Grátis</h2>
        <p className="tl-apoio">Interesses e orçamentos são renovados automaticamente no primeiro dia de cada mês.</p>
      </div>
      <ul className="pl-uso-lista">
        {usageRows.map(([label, used, limit]) => (
          <UsageMeter key={label} label={label} limit={limit} used={used} />
        ))}
      </ul>
    </section>
  ) : (
    <section className="tl-cartao pl-ativo">
      <Icone nome="certoCirculo" tamanho={24} />
      <div>
        <strong>Seu Pro está ativo</strong>
        <p>Uso ilimitado e recursos avançados liberados em todos os seus dispositivos.</p>
      </div>
    </section>
  );

  // Oferta de teste (pre-visualizacao): tela propria, mantida como estava.
  if (offerPreview) {
    return (
      <section className="page-shell subscription-v3 subscription-v3--preview">
        <SubscriptionOfferPreview
          offer={offerPreview}
          isPro={isPro}
          features={PRO_ITEMS}
          canCancel={offerPreview.managed_trial ? offerPreview.managed_trial.can_cancel : subscription?.access_mode === 'pro'}
          isCanceling={isCanceling}
          onCancel={handleCancel}
          onRefresh={loadSubscription}
        />
        {!isPro ? (
          <section className="subscription-v3-usage">
            <div className="subscription-v3-section-copy">
              <span>Seu uso no plano Grátis</span>
              <h2>Você ainda tem espaço para trabalhar</h2>
              <p>Interesses e orçamentos são renovados automaticamente no primeiro dia de cada mês.</p>
            </div>
            <div className="subscription-v3-usage-list">
              {usageRows.map(([label, used, limit]) => (
                <LegacyUsageMeter key={label} label={label} limit={limit} used={used} />
              ))}
            </div>
          </section>
        ) : (
          <section className="subscription-v3-pro-active">
            <span aria-hidden="true">✓</span>
            <div>
              <strong>Seu Pro está ativo</strong>
              <p>Uso ilimitado e recursos avançados liberados em todos os seus dispositivos.</p>
            </div>
          </section>
        )}
        {pendingSection}
      </section>
    );
  }

  return (
    <section className="tl-pagina pl-pagina">
      <header className="tl-cabecalho pl-cabecalho">
        <div>
          <h1 className="tl-titulo">Assinatura</h1>
          {isPro ? (
            <p className="tl-sub">Você está no plano Pro. O plano e o cancelamento ficam aqui.</p>
          ) : isStoreApp ? (
            <p className="tl-sub">Veja o seu plano e quanto você já usou neste mês.</p>
          ) : (
            <p className="tl-sub">
              Organize seu trabalho sem pagar nada e ative o Pro quando precisar de mais volume,
              apresentação e controle.
            </p>
          )}
          {isPro ? null : <p aria-label="Seu plano agora" className="pl-atual" role="group">
            <span>Seu plano agora: <strong>{isPro ? 'Pro' : 'Grátis'}</strong></span>
            <span className="tl-status" data-tom="bom">
              <Icone nome="certoCirculo" tamanho={16} />
              {isPro ? 'Todos os recursos liberados' : 'Acesso permanente, sem cobrança'}
            </span>
          </p>}
        </div>
      </header>

      {pendingSection}

      {usageSection}

      <section aria-label="Comparação de planos" className="pl-planos">
        <article className={`tl-cartao pl-plano pl-plano--pro ${isPro ? 'is-current' : ''}`}>
          <header className="pl-plano-topo">
            <div>
              <h2 className="pl-plano-nome">Pro</h2>
              <p className="tl-apoio">{isStoreApp || isPro ? 'Sem limites' : 'Mais escolhido'}</p>
            </div>
            {isPro || !isStoreApp ? (
              <span className={isPro ? 'pl-etiqueta' : 'pl-etiqueta pl-etiqueta--destaque'}>{isPro ? 'Plano atual' : 'Recomendado'}</span>
            ) : null}
          </header>

          {isStoreApp ? null : (
            <p className="pl-preco">
              <strong>{formatCurrency(pricing.amount)}</strong>
              <span>por {pricing.period || 'mês'}</span>
            </p>
          )}
          <p className="pl-descricao">
            Para trabalhar sem limites e apresentar uma operação mais profissional.
          </p>

          {!isPro ? (
            isStoreApp ? null : (
              <div className="pl-acao">
                <button
                  className="tl-botao tl-botao--primario tl-botao--bloco"
                  disabled={subscription?.payment_mode === 'disabled' || isPaying}
                  onClick={handlePay}
                  type="button"
                >
                  {isPaying
                    ? 'Abrindo pagamento...'
                    : currentPaymentIsPending
                      ? 'Continuar pagamento'
                      : 'Ativar o Pro'}
                </button>
                <p className="tl-apoio pl-meios">
                  <span>Pix mensal</span>
                  <span>Cartão mensal</span>
                </p>
                {paymentNeedsProfile ? (
                  <Link className="pl-perfil" to="/profile">
                    Complete CPF/CNPJ no perfil para continuar
                  </Link>
                ) : null}
              </div>
            )
          ) : null}

          <FeatureList items={PRO_ITEMS} />

          {isPro && !isStoreApp && subscription?.access_mode === 'pro' ? (
            <div className="pl-acao">
              <button
                className="tl-botao tl-botao--bloco"
                disabled={isCanceling}
                onClick={handleCancel}
                type="button"
              >
                {isCanceling ? 'Cancelando...' : 'Cancelar assinatura'}
              </button>
            </div>
          ) : null}
        </article>

        <article className={`tl-cartao pl-plano pl-plano--gratis ${!isPro ? 'is-current' : ''}`}>
          <header className="pl-plano-topo">
            <div>
              <h2 className="pl-plano-nome">Grátis</h2>
              <p className="tl-apoio">Para começar</p>
            </div>
            {!isPro ? <span className="pl-etiqueta">Plano atual</span> : null}
          </header>
          <p className="pl-preco">
            <strong>R$ 0</strong>
            <span>para sempre</span>
          </p>
          <p className="pl-descricao">
            O necessário para receber oportunidades e organizar os primeiros serviços.
          </p>
          <details className="tl-acordeao pl-inclui">
            <summary>O que o Grátis inclui<Icone nome="baixo" tamanho={18} /></summary>
            <FeatureList items={FREE_ITEMS} />
          </details>
        </article>
      </section>


      {!isStoreApp && subscription?.provider_error ? (
        <div className="tl-estado pl-erro" data-estado="erro" role="alert">
          <Icone nome="aviso" tamanho={24} />
          <p>{subscription.provider_error}</p>
        </div>
      ) : null}

      {isStoreApp ? null : (
        <footer className="pl-garantias">
          <span><Icone nome="certo" tamanho={16} />Sem fidelidade</span>
          <span><Icone nome="certo" tamanho={16} />Cancele quando quiser</span>
          <span><Icone nome="certo" tamanho={16} />Seus dados continuam salvos</span>
        </footer>
      )}
    </section>
  );
}
