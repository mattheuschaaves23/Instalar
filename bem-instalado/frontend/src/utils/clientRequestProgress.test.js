import { describe, expect, it } from 'vitest';
import { getClientRequestProgress } from './clientRequestProgress';

describe('próximo passo do cliente', () => {
  it('diferencia pedido direto de pedido na região', () => {
    expect(getClientRequestProgress({ is_direct: true, status: 'open' }).label).toBe('Aguardando o instalador');
    expect(getClientRequestProgress({ status: 'open', interests_count: 0 }).label).toBe('Recebendo interessados');
    expect(getClientRequestProgress({ status: 'open', interests_count: 1 }).label).toBe('Escolha um instalador');
  });
  it('separa rascunho, proposta para responder, ajuste e horário confirmado', () => {
    expect(getClientRequestProgress({ status: 'selected' }).label).toMatch(/^Aguardando orçamento/);
    expect(getClientRequestProgress({ status: 'proposal_sent' }, { status: 'sent' }).label).toBe('Proposta recebida');
    expect(getClientRequestProgress({ status: 'selected' }, { status: 'change_requested' }).label).toBe('Aguardando ajuste');
    expect(getClientRequestProgress({ status: 'scheduled' }, { status: 'change_requested' }).label).toBe('Serviço agendado');
    expect(getClientRequestProgress({ status: 'in_progress' }).label).toBe('Serviço em andamento');
    expect(getClientRequestProgress({ status: 'closed' }, { status: 'sent' }).label).toBe('Serviço concluído');
  });
});
