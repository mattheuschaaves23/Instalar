# Ativação segura do segundo fator do ADM

O segundo fator é exigido apenas para operações administrativas. Não muda o login de clientes e instaladores. Depois de ativado por uma conta, o ADM no navegador usa um código do autenticador ou um código de recuperação; a liberação dura até 30 minutos e pertence à sessão e à conta que a confirmaram. O aplicativo Android/iOS não libera a área ADM com esse segundo fator; use o site no navegador.

## Publicação e cadastro

1. Valide a migração `031_admin_mfa.sql` e o teste `test/adminMfa.integration.test.js` no pipeline com PostgreSQL isolado. Não aponte o teste para produção.
2. Configure uma chave aleatória de 32 bytes em hexadecimal em `ADMIN_MFA_ENCRYPTION_KEY`, somente no backend. Guarde uma cópia em cofre e use chaves distintas em homologação e produção. Não use a chave JWT. Não troque a chave de um ambiente que já tem autenticadores sem um plano de migração.
3. Deixe `ADMIN_MFA_REQUIRED=false` inicialmente. Confira o ID da conta ADM que vai cadastrar o aparelho e configure `ADMIN_MFA_ENROLL_USER_ID`. Gere um convite aleatório de ao menos 24 bytes, codificado em base64url, e configure **somente seu hash SHA-256 hexadecimal** em `ADMIN_MFA_ENROLL_CODE_SHA256`. Entregue o convite por um cofre ou meio privado; não mande pelo chat.
4. A pessoa dá entrada em **Painel ADM**, cola o convite, escaneia o QR (ou insere a chave no autenticador) e confirma os seis dígitos. Guarda os oito códigos de recuperação apresentados uma única vez. Confirme a nova solicitação de 2FA em outra sessão do navegador e remova as duas configurações de convite depois de concluir.
5. Repita com os demais administradores. Só mude `ADMIN_MFA_REQUIRED` para `true` quando todas as contas administrativas ativas tiverem cadastrado e validado a recuperação. Uma conta que já ativou 2FA continua protegida mesmo quando a exigência global estiver desligada.

## Recuperação

Sem acesso ao celular, entre com a sessão normal e selecione **Usar código de recuperação**. Um código consumido não volta a funcionar. Caso o aparelho e todos os códigos sejam perdidos, não desligue a proteção do sistema e não altere o perfil pelo painel de um terceiro. A recuperação deve ser realizada pelo operador autorizado, com verificação independente de identidade, revogação das sessões antigas e novo cadastro para a conta específica. Sem essa confirmação, o ADM permanece bloqueado para a conta.

## Evidência

O checkpoint `ee9e3df` reproduz a ausência de exigência no middleware para uma conta fictícia inscrita. Os testes focados cobrem a ativação com código correto, segredo cifrado, códigos de recuperação armazenados como hashes e de uso único, prova ligada à conta/sessão, expiração e bloqueio na API. O teste de integração usa somente localhost. A homologação com PostgreSQL e a ativação em conta real são etapas separadas da verificação local.

Passaram 327 testes do frontend e 228 do backend; a compilação web passou. A tela de 2FA atingiu 90% de cobertura de linhas e 85,88% de ramificações. Na rodada final do backend, uma suíte de autenticação não relacionada ficou fora e 16 cenários que dependem de banco/configuração, incluindo o novo teste integrado, foram pulados. Nenhuma conta real, configuração de produção ou loja de aplicativos foi alterada.

Referência do código do autenticador: [RFC 6238](https://www.rfc-editor.org/info/rfc6238/).
