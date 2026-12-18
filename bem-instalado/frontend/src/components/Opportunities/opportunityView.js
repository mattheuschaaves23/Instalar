export function getOpportunityTitle(item) {
  return [item.service_label || 'Instalação de papel de parede', item.rooms?.join(', ')].filter(Boolean).join(' · ');
}

export function getOpportunityArea(item) {
  if (item.measurement_detail) return item.measurement_detail;
  if (item.wall_size) return item.wall_size;
  if (item.roll_count) return `${item.roll_count} ${Number(item.roll_count) === 1 ? 'rolo' : 'rolos'}`;
  return 'Medidas a combinar';
}

export function formatOpportunityDate(value, now = Date.now()) {
  const date = value ? new Date(value) : null;
  if (date && Number.isFinite(date.getTime())) {
    const seconds = (now - date.getTime()) / 1000;
    if (seconds >= 0 && seconds < 60) return 'Agora';
    if (seconds >= 60 && seconds < 86400) {
      const hours = seconds >= 3600;
      return new Intl.RelativeTimeFormat('pt-BR').format(-Math.floor(seconds / (hours ? 3600 : 60)), hours ? 'hour' : 'minute');
    }
  }
  return date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date)
    : 'Data não informada';
}

export function getOpportunityState(item) {
  if (item.not_selected) return { key: 'not-selected', label: 'Outro profissional escolhido', hint: 'O cliente seguiu com outro instalador. Seu interesse permanece no histórico.' };
  const closed = {
    expired: ['Pedido expirado', 'O prazo deste pedido terminou. Não é possível enviar um novo interesse.'],
    canceled: ['Cancelado', 'Este pedido foi cancelado.'],
    closed: ['Concluído', 'Este serviço já foi concluído.'],
    completed: ['Concluído', 'Este serviço já foi concluído.'],
  };
  if (closed[item.status]) return { key: item.status, label: closed[item.status][0], hint: closed[item.status][1] };
  if (item.selected_by_me) {
    const progress = ({
      accepted: ['Agendado', 'Confira o horário confirmado. Inicie o serviço quando chegar ao local.'],
      scheduled: ['Agendado', 'Confira o horário confirmado. Inicie o serviço quando chegar ao local.'],
      in_progress: ['Em andamento', 'Quando terminar a instalação, marque o serviço como concluído.'],
    })[item.status];
    const [label, hint] = progress || (item.proposal_status === 'change_requested'
      ? ['Ajuste solicitado', 'Leia a resposta do cliente e envie uma proposta ajustada.']
      : item.proposal_status === 'rejected'
        ? ['Proposta recusada', 'Confira a resposta do cliente antes de decidir se envia outra proposta.']
        : item.status === 'proposal_sent'
          ? ['Proposta enviada', 'Agora é a vez do cliente responder à proposta.']
          : item.status === 'selected' && !item.is_direct && item.whatsapp_url && !item.interaction_blocked
            ? ['Você foi escolhido', 'Fale com o cliente para combinar os detalhes da instalação.']
            : item.linked_budget_status === 'draft'
              ? ['Orçamento a completar', 'O rascunho já tem os dados do pedido. Confira os dados e preencha os valores.']
              : ['Instalador escolhido', 'Envie uma proposta pelo site com valor e horário. Salvar um PDF não envia a proposta.']);
    return { key: 'selected', label, hint };
  }
  if (item.interested_by_me) return { key: 'waiting', label: 'Aguardando cliente', hint: 'Seu interesse foi registrado. A contratação depende da escolha do cliente.' };
  if (item.is_direct) return { key: 'new', label: 'Pedido direto', hint: 'Só você recebeu o pedido. Aceite se quiser preparar um orçamento.' };
  return { key: 'new', label: 'Nova solicitação', hint: 'Demonstre interesse para o cliente conhecer seu perfil.' };
}

export function getLinkedBudgetAction(item) {
  const id = Number(item.linked_budget_id);
  if (!item.selected_by_me || !Number.isSafeInteger(id) || id < 1 || !item.linked_budget_status) return null;
  if (item.linked_budget_status === 'draft') {
    if (['closed', 'completed', 'canceled', 'expired'].includes(item.status)) return null;
    return { label: 'Completar orçamento', to: `/budgets/${id}/complete`, primary: item.status === 'selected' && !item.proposal_status };
  }
  return { label: 'Ver orçamento', to: `/budgets?orcamento=${id}`, primary: false };
}

export function mergeOpportunityPage(current, incoming) {
  const records = new Map(current.map((item) => [item.id, item]));
  incoming.forEach((item) => records.set(item.id, item));
  return [...records.values()];
}
