# Colocando o InstalaPro em operação

Este projeto já tem o fluxo completo de marketplace: o cliente cria um pedido, escolhe um instalador, recebe proposta, aceita o valor e o horário, e o agendamento entra na Agenda do instalador. O painel **Aprovações** permite revisar o certificado, recusar com motivo ou aprovar e publicar o perfil na vitrine.

## Antes do primeiro deploy no Vercel

Cadastre estas variáveis em **Vercel > Project > Settings > Environment Variables** para Preview e Production:

| Variável | Uso |
| --- | --- |
| `DATABASE_URL` | Banco PostgreSQL de produção. |
| `JWT_SECRET` | Chave longa, aleatória e exclusiva para as sessões. |
| `FRONTEND_URL` e `APP_URL` | URL pública final, por exemplo `https://seu-dominio.com.br`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Envio de confirmação de e-mail, proposta e avisos operacionais. Use uma senha de aplicativo quando o provedor exigir. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Segredo exclusivo do servidor: JSON da conta de serviço com acesso ao envio FCM. Para habilitar push, configure no ambiente correspondente ao app. |

O deploy executa somente as migrations versionadas; ele não recria o schema nem apaga dados. Para um banco local novo, use o comando de inicialização local já existente, nunca em produção.

## E-mail e sessão

Contas criadas com senha recebem um link de confirmação. Enquanto o e-mail não é confirmado, ações protegidas da conta ficam bloqueadas. As sessões web passam a usar o cookie `HttpOnly` `instalapro_session`; o token não é salvo no `localStorage` do navegador. Aplicativos nativos continuam usando o armazenamento seguro do dispositivo.

O acesso por senha não exige código de autenticação adicional. A administração continua restrita a contas autenticadas com permissão de administrador. Os campos antigos de verificação em duas etapas permanecem no banco apenas para compatibilidade e não são lidos nem usados para autorizar o acesso; não é necessário migrar ou apagar contas existentes.

## Push no Android

1. No [Firebase Console](https://console.firebase.google.com/), registre o aplicativo **Android** com o pacote `br.com.instalapro.instaladores` no projeto da empresa. Baixe o arquivo `google-services.json` em [Configurações do projeto](https://firebase.google.com/docs/android/setup). Use o mesmo projeto no build e no servidor.
2. No GitHub, em **Settings → Secrets and variables → Actions**, salve o conteúdo do arquivo no segredo `ANDROID_GOOGLE_SERVICES_JSON` e o ID do projeto na variável `FIREBASE_ANDROID_PROJECT_ID`. O workflow **Android Instaladores** confere o pacote e o projeto e não gera um release sem os recursos do Firebase no APK.
3. No Google Cloud, habilite a **Firebase Cloud Messaging API** e dedique uma conta de serviço ao envio. Dê somente as permissões de envio necessárias. Cadastre o JSON dessa conta como variável sensível `FIREBASE_SERVICE_ACCOUNT_JSON` no ambiente **Production** do projeto Vercel do backend e gere um novo deploy. Siga o [guia oficial do FCM](https://firebase.google.com/docs/cloud-messaging/send/v1-api). Nunca coloque a chave privada da conta de serviço no GitHub Actions, no app, no navegador ou em chat.
4. Após gerar um APK assinado, instale-o em um Android físico com Serviços do Google Play. Entre com uma conta de teste de instalador, permita as notificações e deixe o app em segundo plano. Envie um pedido de teste pelo link do perfil e confira o push, a abertura do app e o pedido em **Oportunidades**. Repita com a tela bloqueada e depois de dispensar o app da lista de recentes (não use **Forçar parada**). Para validar também a jornada do app, teste login com senha e Google, cadastro, recuperação, GPS/CEP e PDF.

O indicador `native_push_configured` confirma apenas a inicialização do SDK no servidor, não a entrega nem as permissões da conta de serviço no Google Cloud. Sem a configuração ou se o push falhar, o aviso interno do pedido continua disponível. iOS/APNs requer homologação própria.

## SEO e Google

`robots.txt` e `sitemap.xml` agora são arquivos estáticos reais. Quando trocar o domínio Vercel por um domínio próprio, atualize as URLs em `frontend/public/robots.txt`, `frontend/public/sitemap.xml` e `frontend/index.html`, depois faça novo deploy. Cadastre o sitemap em [Google Search Console](https://search.google.com/search-console/).

As páginas públicas recebem título, descrição, canonical e Open Graph no navegador. Para SEO máximo em compartilhamentos e crawlers sem JavaScript, a próxima evolução é renderização no servidor (SSR/prerender); isso não é necessário para o funcionamento do marketplace.

## Verificação após o deploy

1. Crie uma conta com senha e confirme o e-mail pelo link recebido.
2. Envie um certificado de instalador e, como administrador autenticado, aprove-o em **Aprovações**.
3. Como cliente, publique um pedido, escolha o instalador, aceite uma proposta e confira o horário na Agenda.
4. Confira e-mail e push para proposta, aceite e atualização do serviço.
5. Abra `/robots.txt` e `/sitemap.xml` diretamente no domínio público e envie o sitemap ao Search Console.
