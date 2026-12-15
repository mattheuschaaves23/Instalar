# PR #52: confirmação de e-mail

## Comportamento esperado

- Quem já entrou na conta em que se cadastrou consegue confirmar o e-mail pelo link, uma vez.
- Quem abre o link sem sessão recebe orientação para entrar como cliente ou instalador e reabrir o link. A confirmação não acontece em outra conta ou em uma sessão que deixou de valer.

## Evidência

- RED: `node --test test/emailVerification.test.js` apresentou três falhas nos novos contratos. `node node_modules/vitest/vitest.mjs run src/components/Auth/EmailVerification.test.jsx` apresentou uma falha na orientação de entrada.
- GREEN: `node --test --test-concurrency=1 test/emailVerification.test.js test/authCapabilities.test.js test/oauthAccountLinking.test.js` passou os 19 testes selecionados. A suíte da tela passou os dois testes, incluindo a renderização dupla do Strict Mode sem reenviar a confirmação.
- Suíte do backend: 254 passaram, 19 testes opt-in ficaram pulados, nenhum falhou. A suíte do marketplace requer um PostgreSQL local isolado. O relatório de cobertura mediu 70,60% das linhas do controlador de autenticação completo, que também contém cadastro, login, perfis e recuperação.
- Suíte do frontend: 713 testes aprovados em 83 arquivos; build do frontend concluído. O teste com uma conta Google real deve ser feito na prévia antes de publicar em produção; testes com respostas simuladas não substituem esse passo.
