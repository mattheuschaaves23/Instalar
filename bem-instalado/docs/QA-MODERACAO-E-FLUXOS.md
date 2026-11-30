# InstalarPro — moderação e homologação

Preparação para lançamento · Banco isolado e usuários fictícios. Este roteiro não altera dados de produção.

## O que mudou

- Cliente: denunciar ou bloquear pelo perfil e pela lista de interessados. Em **Meus pedidos → Contas bloqueadas** é possível desfazer o bloqueio.
- Instalador: denunciar pedidos ou avaliações e bloquear o autor quando houver uma conta vinculada. Para desfazer, usar **Configurações → Bloqueios**.
- O bloqueio impede novas interações entre as contas sem apagar o histórico ou cancelar serviços em andamento. Pedidos de visitantes sem conta podem ser denunciados, mas não há uma identidade para bloquear.
- **Painel ADM → Denúncias**: filtrar por tipo e situação, analisar, arquivar, ocultar e restaurar. A fila é privada; decisões ficam registradas. A prévia não inclui os campos de telefone, endereço ou códigos de acesso dos pedidos.
- As regras de publicação e o aceite dos termos têm versão. O aceite é conferido antes de publicar perfil e avaliações. Pedidos continuam exigindo consentimento no próprio formulário.

## O que validar antes de publicar

Usar o CI com `TEST_DATABASE_URL` local para validar a migração `032_content_moderation.sql` junto com a `031_admin_mfa.sql` já publicada. O preview padrão da Vercel não aplica migrações; não testá-lo gravando no banco de produção. Os testes registrados em 27 de novembro são do protótipo e não substituem os checks desta versão.

| Área | Evidência |
| --- | --- |
| Moderação | Integração com PostgreSQL: permissões, fila privada, denúncia, revisão oculta/restaurada, novo pedido invisível à conta bloqueada e serviço agendado concluído sem perder o histórico. |
| Interface | Conferir denúncia no perfil em desktop, bloqueio e desbloqueio no celular e decisão da fila do ADM. Visitantes são orientados a entrar. |
| Pedido pelo site | Integração: publicação, vínculo com a conta, privacidade, busca por região, aviso interno, interesse e escolha; cliques simultâneos não duplicam o interesse nem selecionam dois instaladores. |
| Pedido pelo link | Integração: visitante sem conta, antirrobô simulado, link Pro, perfil fora da busca, acesso limitado ao instalador escolhido e rascunho com os dados enviados pelo cliente. |
| Orçamento e agenda | Testes de catálogo, quantidade, edição, cliente só com nome, regras de pagamento do orçamento, geração de PDF, link de WhatsApp, aprovação e reagendamento com verificação de conflito. |
| Proposta e avaliação | Integração: solicitar mudança, rejeitar, aprovar, agendar, iniciar, concluir e avaliar o serviço. |
| Conta e localização | Testes de cadastro, senha, recuperação com e-mail simulado, regras de sessão, CEP/endereço e GPS com entrada simulada. |

## O que ainda precisa de homologação antes do lançamento

1. Validar login com uma conta Google real e resolver o cenário antigo de vinculação de conta marcado como `TODO` em `backend/test/oauthAccountLinking.test.js`.
2. No APK de teste em um Android, conferir permissão e precisão do GPS, Turnstile real, download/abertura do PDF e abertura do compartilhamento no WhatsApp. Gerar um link ou arquivo no teste não comprova a abertura em outro app.
3. Validar o envio da notificação com o app fechado. Os avisos internos passaram, mas não havia `google-services.json` no checkout local e a configuração de entrega do Firebase em produção não foi confirmada.
4. Repetir a jornada em homologação no mesmo build que irá à loja e revisar telas secundárias em dispositivos reais. Não houve regressão visual contra uma baseline nem auditoria completa por leitor de tela.

Assinatura e Asaas não foram alterados. Os testes automatizados desta etapa não validam cobrança em produção.

## Ordem de liberação compatível com o app

1. Validar a migração e a fila no banco de homologação com 2FA do ADM mantido. Testar denúncia, bloqueio, restauração e publicação com aceite atual no build candidato.
2. Subir o backend e a web coordenando com a disponibilização do Android atualizado. O APK anterior não tem a tela de aceite de moderação: edição de conteúdo do perfil e avaliação ficam indisponíveis até usar a web atualizada ou instalar a nova versão. A leitura e serviços já agendados continuam disponíveis. Não desligar o aceite obrigatório para publicar o candidato.
3. Designar uma pessoa para acompanhar **Painel ADM → Denúncias**, registrar o motivo de cada decisão e encaminhar casos urgentes ou contestações para o suporte.
