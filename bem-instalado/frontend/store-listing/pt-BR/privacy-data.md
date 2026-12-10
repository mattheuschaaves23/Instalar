# Privacidade e segurança dos dados

Base para os formulários das lojas. Atualizado em 2026-12-09, conferido contra o
código do app dos instaladores. Conferir de novo quando uma função nova enviar
outro tipo de dado ao servidor.

O app do iPhone e do Android é uma web view: tudo o que ele envia ao backend conta
como coletado pelo app. O que acontece só no site (compra e pagamento do plano,
pedido do cliente com localização do aparelho) não é coletado pelo app.

## Google Play — Segurança dos dados

- Criptografia em trânsito: `Sim` (HTTPS).
- Exclusão: `Sim`, dentro do app e em `https://instalarpro.com.br/excluir-conta`.
- Conta obrigatória: `Sim`, conta profissional de instalador.
- Anúncios: `Sim`, quadro "Patrocinado" no painel, vendido pela própria empresa,
  sem SDK de anúncios.

| Categoria | Dado | Para quê | Vinculado |
| --- | --- | --- | --- |
| Informações pessoais | Nome, e-mail, telefone, endereço, IDs de usuário e documento opcional (CPF, CNPJ ou RG) do instalador; nome, telefone, e-mail e endereço dos clientes que ele cadastra | Conta, pedidos, orçamentos e suporte | Sim |
| Localização aproximada | Coordenada da cidade, calculada no servidor a partir da cidade e do estado informados | Mostrar pedidos no raio de atendimento | Sim |
| Mensagens | Conversas do suporte no app | Suporte | Sim |
| Fotos e vídeos | Foto de perfil, logo, portfólio, produtos e vídeo enviados | Perfil profissional | Sim |
| Arquivos e documentos | Certificado e documentos profissionais | Verificação do instalador | Sim |
| Outro conteúdo do usuário | Orçamentos, perfil, produtos, interesses em pedidos e denúncias | Funcionalidades do app | Sim |
| Diagnóstico | Erro de tela enviado sem login | Corrigir falhas | Não |
| IDs do dispositivo | Token de notificação (só Android) | Avisos do app | Sim |

Não declarado: informações financeiras. O plano é comprado e pago no site; o app
só lê se a conta está no plano Grátis ou Pro e não envia dado de pagamento nem de
compra. O valor dos orçamentos é dado de serviço do instalador.

## Apple — Privacidade do app (App Privacy)

Rastreamento: `Não` (nenhum dado é cruzado com dados de terceiros para publicidade
nem enviado a corretor de dados). Todos os itens abaixo: finalidade
`App Functionality`, sem `Third-Party Advertising` e sem `Analytics`.

| Tipo na Apple | O que é no app | Vinculado ao usuário |
| --- | --- | --- |
| Contact Info > Name | Nome do instalador e dos clientes que ele cadastra | Sim |
| Contact Info > Email Address | Idem | Sim |
| Contact Info > Phone Number | Idem (WhatsApp) | Sim |
| Contact Info > Physical Address | Cidade e estado do instalador; endereço dos clientes cadastrados | Sim |
| Location > Coarse Location | Coordenada da cidade calculada no servidor (o app não lê o GPS) | Sim |
| User Content > Photos or Videos | Foto de perfil, logo, portfólio, produtos, certificado e vídeo | Sim |
| User Content > Customer Support | Conversas do suporte no app | Sim |
| User Content > Other User Content | Orçamentos, perfil, produtos, interesses e denúncias | Sim |
| Identifiers > User ID | Identificador da conta | Sim |
| Diagnostics > Crash Data | Erro de tela enviado sem login (`/public/client-errors`) | Não |
| Other Data Types | Documento opcional (CPF, CNPJ ou RG) | Sim |

Não declarar no iPhone, enquanto o código for este:

- `Purchases` e `Financial Info`: o app não envia dado de compra nem de pagamento
  (mesma regra usada no Google).
- `Identifiers > Device ID`: o iPhone não registra token de notificação. Se o push
  do iOS for ligado (`REACT_APP_IOS_PUSH=true`), declarar `Device ID`.
- `Precise Location`: o app do instalador não pede a localização do aparelho; só
  as telas do cliente, no site, pedem.
- `Usage Data` e `Analytics`: não há biblioteca de análise no app.

As respostas da Apple podem ser mudadas a qualquer momento, sem nova versão.
