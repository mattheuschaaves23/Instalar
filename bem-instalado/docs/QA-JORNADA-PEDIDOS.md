# Jornada de pedidos: cliente e instalador

## Objetivo

Cada pessoa consegue identificar em qual etapa está e retomar o pedido certo sem criar outro rascunho. Este trabalho não transforma o PDF em uma proposta enviada automaticamente nem altera a data aceita pelo cliente sem um novo acordo.

## Caminhos verificados

- Pedido pela busca: interesse → escolha → rascunho único → envio da proposta → pedido de ajuste ou aceite → instalação na Agenda → conclusão → avaliação. O teste HTTP usa PostgreSQL isolado, contas fictícias e integrações externas simuladas.
- Link do perfil: somente o instalador indicado recebe aviso; o destino carrega aquele pedido. Dois aceites simultâneos retornam o mesmo rascunho. Dados do formulário já aparecem no rascunho e, depois de completado, na ficha do cliente.
- Notificação, Oportunidades e Agenda: os links levam ao pedido ou orçamento específico. Uma proposta já enviada não é confundida com o PDF salvo; um pedido concluído não pode abrir um formulário de nova proposta.
- No navegador local com API simulada, o atalho para o rascunho e a abertura de Meus pedidos com o próximo passo ficaram visíveis em 375, 768 e 1440 px, sem rolagem horizontal nem exceções de página.
- Na largura de 375 px, foi exercitado o retorno de uma proposta, seu aceite com confirmação única e o link para avaliar após a conclusão.
- As duas telas de criação bloqueiam um segundo envio enquanto o primeiro está em andamento. Isso não equivale a deduplicar automaticamente uma nova tentativa depois de perder a conexão.

## Limites

- Não foram criados pedidos no site oficial nem enviados WhatsApp, e-mails ou notificações reais. Os testes do PostgreSQL destinam-se ao banco isolado da CI; não apontá-los à produção.
- A edição de data de agendamentos manuais tem teste próprio. Instalações confirmadas por proposta no site ainda precisam de um fluxo de reagendamento que preserve a data atual até o cliente aceitar outra.
- Sem imagens de referência versionadas para estas telas, comparação visual automatizada é inconclusiva. A checagem em larguras simuladas não substitui teste em aparelho físico.
