# Checklist de publicação

## Pronto no repositório

- [x] Identificador único: `br.com.instalapro.instaladores`.
- [x] Android com `targetSdk 36`.
- [x] Geração de Android App Bundle (`.aab`) para a Play Store.
- [x] Atualizações distribuídas exclusivamente pela Google Play.
- [x] Projeto iOS criado com Capacitor.
- [x] Manifesto de privacidade do iOS com o motivo obrigatório do Preferences.
- [x] Validação iOS automatizada em macOS 26 e Xcode 26.
- [x] iOS 1.0.38 (build 38), só iPhone, região pt-BR e nome `InstalarPro` no aparelho.
- [x] Textos de uso da câmera e do microfone; `ITSAppUsesNonExemptEncryption = false`.
- [x] Envio ao TestFlight sem Mac: `.github/workflows/ios-testflight.yml`, só por disparo manual.
- [x] Ícones de loja e imagem de destaque.
- [x] Política de Privacidade pública.
- [x] Página pública de exclusão de conta.
- [x] Exclusão definitiva dentro do aplicativo.
- [x] Cancelamento de recorrência antes da exclusão.
- [x] Checkout Asaas mantido no site e removido dos aplicativos das lojas.
- [x] Login com Google oculto no iOS; acesso próprio por e-mail e senha.
- [x] Textos das duas lojas em português.

## Necessário no Google Play Console

- [ ] Criar ou confirmar a conta de desenvolvedor e pagar a taxa do Google.
- [ ] Concluir verificação de identidade e dados de contato.
- [ ] Criar o app com o nome `InstalarPro`.
- [ ] Preencher presença na loja, conteúdo do app e Segurança dos dados.
- [ ] Enviar ícone, imagem de destaque e capturas de tela do Android.
- [ ] Criar uma conta de demonstração aprovada e informar acesso ao revisor.
- [ ] Se a conta pessoal for nova, concluir o teste fechado exigido pelo Google.
- [ ] Enviar o `.aab` gerado pelo workflow Android.

## Necessário no Apple Developer e App Store Connect

- [ ] Titular da conta: pedir acesso à App Store Connect API (Usuários e acesso >
  Integrações) e aceitar os contratos pendentes em Negócios.
- [ ] Titular ou Admin: gerar uma chave de equipe (Team key) com papel Admin e
  guardar o `.p8`, que só pode ser baixado uma vez.
- [ ] Registrar o identificador `br.com.instalapro.instaladores`.
- [ ] Criar o app no App Store Connect com esse identificador (nome `InstalarPro`,
  idioma Português do Brasil).
- [ ] Cadastrar os quatro segredos listados no início do workflow iOS TestFlight.
- [ ] Rodar o workflow (Actions > iOS TestFlight > Run workflow) e testar no
  TestFlight interno: login, cadastro, recuperação de senha, câmera, PDF e exclusão.
- [ ] Informar Privacidade do App, classificação etária e status de trader (DSA).
- [ ] Enviar as capturas do iPhone com Dynamic Island, tela média (`1206 x 2622`).
- [ ] Informar a conta de demonstração (não pode expirar) e as notas para a análise.
- [ ] Enviar a versão para análise.

## Capturas recomendadas

Mais da metade deve mostrar o app em uso; a tela de login não conta.

1. Início com indicadores fictícios.
2. Oportunidades da região.
3. Orçamentos.
4. Criação de orçamento.
5. Agenda.
6. Clientes.
7. Avaliações.

Antes das capturas, usar uma conta fictícia, ocultar dados reais e conferir que
nenhuma tela mostra preço, plano pago ou compra.
