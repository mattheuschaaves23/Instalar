# Verificação da navegação do painel

- Antes da correção (`3e2b5d7`): com o módulo da próxima página pendente, o endereço mudava, mas o menu ainda não marcava a nova página. Ao voltar à Dashboard com a API pendente, os indicadores sumiam. Os testes da Agenda também detectaram que o contador usava a lista completa e que a listagem aguardava uma consulta para iniciar a outra.
- Depois: o menu responde enquanto o módulo ainda carrega; a Dashboard mostra os indicadores recentes da mesma sessão e busca os dados novos em segundo plano. Os testes verificam deduplicação, isolamento entre contas, pré-carregamento e respeito à economia de dados. A Agenda tem uma resposta reduzida para o contador e carrega as duas fontes em paralelo na visão completa.
- Validação local: 726 testes de frontend passaram; no backend, 256 passaram e 19 testes opcionais de banco foram pulados. O build de produção do frontend passou. Nos dois módulos de pré-carregamento e cache, a cobertura foi de 98,68% das linhas e 90,52% das ramificações.
- A primeira consulta ainda depende do servidor e da rede. Os testes simularam carregamento pendente; não houve medição nem publicação em produção.
