# Orbia — instruções para o agente

## Protocolo de continuidade (obrigatório)

Ao iniciar qualquer sessão, antes de executar tarefas:

1. Ler `README.md`, `docs/SESSION_LOG.md`, `docs/ROADMAP.md` e os ADRs relevantes em `docs/DECISIONS.md`.
2. Comparar o SESSION_LOG com o estado real do repositório (`git status`, `git log`) e sinalizar divergências.
3. Apresentar ao usuário o resumo do estado atual e confirmar o ponto de retomada.

Ao encerrar a sessão: adicionar entrada nova no topo do histórico de `docs/SESSION_LOG.md` (estrutura de 9 itens, com data e horário), sem apagar registros anteriores.

## Regras

- ADRs (`docs/DECISIONS.md`) são a fonte oficial das decisões arquiteturais.
- Não avançar decisões pendentes de aprovação do usuário.
- Não registrar tarefa como concluída sem validação; não inventar resultados de testes.
- Não fazer commit sem pedido explícito do usuário.
- Números não medidos são marcados `[HIPÓTESE]`.
- Documentação e respostas em português do Brasil.
