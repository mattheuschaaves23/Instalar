# App Store — Português (Brasil)

Atualizado em 2026-12-09. Limites conferidos na ajuda do App Store Connect
(App information e Platform version information).

## Informações do app

- Nome (até 30 caracteres): `InstalarPro` (11). Se o nome já estiver em uso na
  App Store: `InstalarPro Instaladores` (24).
- Subtítulo (até 30): `Orçamentos, agenda e clientes` (29).
- Categoria primária: `Negócios`. Secundária: `Produtividade`.
- Política de Privacidade: `https://instalarpro.com.br/privacidade`
- URL de suporte (precisa levar a um contato real): `https://instalarpro.com.br/privacidade`,
  que mostra a empresa, o CNPJ e o e-mail, até existir uma página própria de suporte.
- URL de marketing (opcional): `https://instalarpro.com.br`
- Copyright: `2026 BEM INSTALADO HOME DECOR LTDA`
- Nome no aparelho (`CFBundleDisplayName`): `InstalarPro`, o mesmo da loja
  (diretriz 2.3.8). O teste `src/utils/iosAppStore.test.jsx` segura isso.

## Texto promocional (até 170)

Receba pedidos de instalação de papel de parede da sua região, monte orçamentos em
PDF e organize clientes e agenda direto no celular.

## Palavras-chave (até 100 bytes, separadas por vírgula, sem espaço)

`papel de parede,instalador,orçamento,agenda,clientes,pedidos,revestimento,adesivo,rodapé,obra`

## Descrição (até 4000, sem HTML)

O InstalarPro organiza a rotina do instalador profissional de papel de parede.

Veja os pedidos de instalação da sua região, com medidas, prazo e fotos do
ambiente, e mostre ao cliente que você tem interesse. Quando ele escolher o seu
perfil, prepare o orçamento, agende a instalação e acompanhe cada atendimento pelo
celular.

Com o InstalarPro você pode:

- ver pedidos de instalação da sua região;
- demonstrar interesse nos serviços que combinam com você;
- criar orçamentos por rolo ou por metro quadrado e salvar em PDF;
- organizar clientes e dados de contato;
- controlar a agenda de instalações;
- manter o perfil profissional com fotos dos seus trabalhos;
- acompanhar as avaliações dos clientes;
- falar com o suporte dentro do app;
- usar fundo claro ou escuro.

O aplicativo é exclusivo para instaladores. Os clientes pedem a instalação pelo
site do InstalarPro.

## O que não pode aparecer na página da loja

- Preço, plano pago, "Pro", compra no site ou link de pagamento (3.1.1, 2.3.7 e a
  regra do Brasil para a página do produto).
- Nome ou selo do Google Play e do Android (2.3.10).
- Dados de pessoa real nas capturas (2.3.9). Mais da metade das capturas deve
  mostrar o app em uso; tela de login não conta (2.3.3).

## Capturas

- Exigido: iPhone com Dynamic Island, tela média, `1206 x 2622` (ou `1179 x 2556`).
- Opcional: iPhone com Dynamic Island, tela grande, `1320 x 2868`.
- Até 10 por tamanho, PNG ou JPEG sem transparência. Sem iPad: o app é só iPhone
  (`TARGETED_DEVICE_FAMILY = 1`).

## Notas para a análise da Apple (App Review Information > Notes, até 4000 bytes)

Escrever em inglês. Opção (a), ordem do Fellipe em 09/12/2026: o app do iPhone não
mostra plano, Pro, cota, preço nem caminho para a tela de plano; quem já é Pro usa os
recursos normalmente (`src/utils/iosPlanVisibility.test.jsx`). A segunda frase de
"Plans" conta à Apple que há contas com limites maiores combinados fora do app, para
não parecer recurso escondido (2.3.1). Tirar a frase só com decisão do Fellipe.

```text
InstalarPro is a free app for professional wallpaper installers in Brazil,
published by BEM INSTALADO HOME DECOR LTDA. Homeowners post installation requests
on our website (instalarpro.com.br). Installers use this app to see requests in
their region, show interest, prepare quotes (exported as PDF), manage their
clients and schedule installations.

Sign-in: please use the demo account in the Sign-In Information fields. It is an
approved installer account with sample data (clients, quotes, schedule, reviews).
No verification code is needed. The app uses only its own email and password
accounts, so Sign in with Apple is not required (4.8). The Google sign-in offered
on our website is intentionally not shown in the iOS app.

Account deletion: menu > Configurações > Exclusão da conta. The account is deleted
inside the app, without contacting support.

User-generated content: homeowners' requests and reviews are user-generated.
Users accept the terms of use before posting, can report a request, a review or a
profile (Denunciar) and block an account (Bloquear). Blocked accounts are managed in
Configurações. Our team reviews reports and removes content or accounts that
break the terms.

Sponsored card: the dashboard may show one card labeled "Patrocinado" with
partner content sold directly by our company. There is no ad SDK and no tracking.

Plans: the iOS app sells nothing. It has no in-app purchases and shows no plans,
prices, purchase screens or links to buy anything. Some installer accounts have
higher usage limits that were arranged outside the app; the app only reads the
account's limits from our server.

Camera and microphone are requested only when the user chooses to take a photo or
record a video to upload (profile, portfolio, products, certificate).
Push notifications are not enabled in this version.
```
