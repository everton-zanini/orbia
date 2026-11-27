# Limites do Cloudflare Free

**Decisão do projeto:** operar somente no plano Free (ADR-001). Valores verificados na documentação oficial em **27/11/2026**. Revalidar antes de cada fase.

> **Cotas por conta:** os limites diários e de cron valem para a conta inteira, somando todos os Workers e bases. Por isso a produção fica em conta própria, separada de dev/staging (ADR-020). Cada Worker com cron 1/min usa 1 dos 5 slots de cron da conta e ~1.440 invocações/dia.

## 1. Limites relevantes

| Produto | Limite Free | Fonte |
|---|---|---|
| Workers | 100.000 requests/dia (reset 00:00 UTC; excedente → erro 1027) | workers/platform/limits |
| Workers | **10 ms de CPU por request HTTP** | idem |
| Workers | 50 subrequests/request; 128 MB memória; 64 MiB tamanho; 100 Workers/conta | idem |
| Cron Triggers | 5 por conta | idem |
| Static assets | Requests **grátis e ilimitados**; 20.000 arquivos/versão; 25 MiB/arquivo. Rotas com `run_worker_first` invocam o Worker (contam) | workers/static-assets/billing-and-limitations |
| D1 | 10 bases/conta; **500 MB por base**; 5 GB total | d1/platform/limits |
| D1 | 5 milhões de linhas lidas/dia; **100.000 linhas escritas/dia**; ao estourar, queries falham até 00:00 UTC | d1/platform/pricing |
| D1 | 50 queries por invocação (um `batch()` conta como 1) | d1/platform/limits |
| D1 | `batch()` é transação SQL com rollback; FKs aplicadas por padrão | d1/worker-api, d1/sql-api/foreign-keys |
| KV | 100.000 leituras/dia; **1.000 escritas/dia**; 1 escrita/s por chave | kv/platform/limits |
| Queues | Disponível; 10.000 operações/dia; retenção fixa 24 h | queues/platform/pricing |
| Durable Objects | Só backend SQLite; 100.000 requests/dia; 13.000 GB-s/dia | durable-objects/platform/pricing |
| Cloudflare for SaaS | Disponível no Free; **100 custom hostnames grátis**, US$ 0,10/mês cada adicional; **sem apex e sem curinga** | cloudflare-for-saas/plans |
| Rate limiting binding | Disponibilidade no Free **não declarada** na doc → spike 2 | workers/runtime-apis/bindings/rate-limit |

## 2. Orçamento de escrita por agendamento

O D1 cobra 1 linha por linha escrita **mais 1 por índice afetado**. Estimativa para corte de 60 min, barbeiro + cadeira:

| Item | Granularidade 15 | Granularidade 5 |
|---|---|---|
| `resource_occupancy` (slots × 2 recursos, PK) | 8 | 24 |
| índice `appointment_id` da ocupação | 8 | 24 |
| `appointments` + índices | ~4 | ~4 |
| `appointment_resources` | ~2 | ~2 |
| `customers` (upsert) | ~2 | ~2 |
| `outbox` (confirmação + lembrete) + processamento | ~6 | ~6 |
| `audit_logs` (quando aplicável) | ~1 | ~1 |
| **Total aproximado** | **~31** | **~63** |

Somando cancelamentos/reagendamentos (liberação também escreve), sessões, cadastros e notificações:

> **Capacidade estimada: ~1.500 a 2.500 agendamentos/dia para a plataforma inteira** com granularidade 15. Com granularidade 5, cerca da metade.

Medir na F4 com contagem real (`meta.rows_written` das respostas do D1) e atualizar esta tabela.

## 3. Medidas para caber no Free

| Medida | Economia |
|---|---|
| Granularidade padrão 15 min | 3× menos linhas de ocupação que 5 min |
| Sessão sem sliding expiry (renova só com < 25% do TTL) | Evita 1 escrita por request autenticado |
| Auditoria só para ações sensíveis | Evita log de toda leitura/edição trivial |
| Outbox drenado por 1 cron/min (sem Queue) | Cron não tem custo; Queue Free ≈ 3 mil mensagens/dia |
| Sem KV no caminho quente | KV leitura teria o mesmo teto de requests |
| Cache de tenant em memória + Cache API | Reduz leituras D1 por request |
| Índices mínimos | Cada índice custa escrita |
| Retenção curta de logs (30 dias) | Controla os 500 MB |
| Limites por plano (agendamentos/mês, notificações/dia) | Um tenant não esgota a cota compartilhada |

## 4. CPU (10 ms)

| Ponto de risco | Mitigação |
|---|---|
| Hash de senha (PBKDF2) | Spike 1 calibra iterações; se inviável, login por código por e-mail (decisão volta ao usuário) |
| Cálculo de disponibilidade com muitos recursos/dias | Calcular por dia e por unidade; paginação de datas |
| Geração de ícones/manifest | Ícones gerados no upload (front) e salvos no R2; manifest é JSON pequeno |
| Validação Zod em payloads grandes | Limitar tamanho de body |

## 5. Degradação controlada

Quando a cota diária estourar (reset 00:00 UTC = 21:00 em Brasília):

- API retorna erro tipado `PLATFORM_QUOTA_EXCEEDED` (503).
- Painel exibe aviso de indisponibilidade temporária.
- Página pública desabilita a reserva e mostra contato do estabelecimento.
- Requests de Worker acima de 100k/dia retornam erro 1027 da Cloudflare (fora do controle da aplicação); assets continuam servidos.

## 6. Gatilhos para migrar ao Workers Paid (US$ 5/mês)

Migrar quando **qualquer** condição ocorrer:

- Escritas D1 > 60% da cota diária por 7 dias seguidos.
- Requests Worker > 60% da cota diária por 7 dias seguidos.
- `DB_TENANT` > 350 MB.
- Erros de CPU (exceeded CPU) > 0,1% dos requests.
- Primeiro cliente pagante com volume previsto acima da capacidade estimada.

Monitoramento: GraphQL Analytics API da Cloudflare (sem contadores próprios gravados por request).

## 7. Custos fora do Workers

| Item | Custo |
|---|---|
| Domínio da plataforma | Registro anual (registrador à escolha) |
| Custom hostnames > 100 | US$ 0,10/mês cada |
| E-mail transacional | Conforme provedor (F5) |
| WhatsApp oficial | Cobrança por conversa da Meta/BSP (F5) |
| Gateway de pagamento | Taxas por transação (F6) |
