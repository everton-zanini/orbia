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

## Pacote de revisão por etapa (regra permanente desde 09/12/2026)

Toda etapa termina com um pacote de revisão técnica para revisão independente (ChatGPT):

- Caminho: `review/<fase>/etapa-<NN>/orbia-<fase minúscula>-etapa-<NN>.zip` e `review/<fase>/etapa-<NN>/resumo.md` (ex.: `review/F1/etapa-03/`).
- `review/` é ignorada pelo Git. Nunca sobrescrever pacotes de etapas anteriores.
- O ZIP preserva a estrutura de diretórios e contém o código criado/alterado, configurações, testes, infraestrutura, schemas/contratos/migrations e os documentos de arquitetura e planejamento necessários para a revisão.
- Nunca incluir: `.git`, `node_modules`, `.tsbuild/`, `*.tsbuildinfo`, artefatos de build, `.wrangler`, volumes/dados do Docker, `.dev.vars` reais, credenciais, arquivos pessoais ou temporários. Incluir exemplos de configuração (ex.: `.dev.vars.example`).
- `resumo.md` com os 18 itens: identificação; objetivo; escopo implementado; arquitetura e decisões; arquivos criados/alterados/removidos; componentes e fluxos; dependências e justificativas; comandos e resultados; testes automatizados; cobertura; critérios atendidos e não atendidos; evidências dos spikes; pendências e limitações; riscos; diferenças em relação ao plano; decisões que exigem aprovação; estado do Git e último commit; como reproduzir. Distinguir: implementado, testado e aprovado, testado e reprovado, não testado, hipótese, pendente de decisão.
- Validar antes de entregar: o ZIP abre, contém os arquivos esperados, não tem segredos, e o `resumo.md` corresponde ao conteúdo real do ZIP.
