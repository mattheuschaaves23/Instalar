export function getClientRequestProgress(request, proposal) {
  const proposalStatus = proposal?.status ?? request.proposal_status;
  switch (request.status) {
    case 'closed':
    case 'completed':
      return { label: 'Serviço concluído', hint: 'Se ainda não avaliou, conte como foi o atendimento.', tone: 'success' };
    case 'canceled':
      return { label: 'Pedido cancelado', hint: 'Não há nenhuma ação pendente neste pedido.', tone: 'canceled' };
    case 'expired':
      return { label: 'Pedido expirado', hint: 'Se ainda precisar do serviço, crie um novo pedido.', tone: 'canceled' };
    case 'accepted':
    case 'scheduled':
      return { label: 'Serviço agendado', hint: 'Confira o horário confirmado na proposta.', tone: 'success' };
    case 'in_progress':
      return { label: 'Serviço em andamento', hint: 'O instalador vai marcar a conclusão quando terminar.', tone: 'scheduled' };
    case 'open':
    case 'direct_pending':
      return request.is_direct
        ? { label: 'Aguardando o instalador', hint: 'Somente o profissional do link recebeu o pedido. Aguarde o aceite.', tone: 'scheduled' }
        : Number(request.interests_count) > 0
          ? { label: 'Escolha um instalador', hint: 'Compare os perfis de quem se interessou e escolha quem vai preparar o orçamento.', tone: 'scheduled' }
          : { label: 'Recebendo interessados', hint: 'Os profissionais da região podem demonstrar interesse no seu pedido.', tone: 'scheduled' };
    case 'proposal_sent':
    case 'selected':
      if (proposalStatus === 'change_requested') {
        return { label: 'Aguardando ajuste', hint: 'O instalador recebeu seu pedido de ajuste. Aguarde a nova proposta.', tone: 'scheduled' };
      }
      if (proposalStatus === 'rejected') {
        return { label: 'Proposta recusada', hint: 'Nenhum horário foi confirmado. O instalador pode enviar uma nova proposta.', tone: 'scheduled' };
      }
      return request.status === 'proposal_sent'
        ? { label: 'Proposta recebida', hint: 'Confira o valor e o horário. Você pode aceitar, pedir um ajuste ou recusar.', tone: 'scheduled' }
        : { label: 'Aguardando orçamento do instalador', hint: 'O instalador pode enviar a proposta com valor e horário. O serviço ainda não está confirmado.', tone: 'scheduled' };
    default:
      return { label: 'Em acompanhamento', hint: 'Abra o pedido para consultar as últimas informações.', tone: 'scheduled' };
  }
}
