# Limites do Cloudflare Free

**Posição do projeto (ADR-001, revisado em 27/11/2026):** o MVP começa no **Workers Free** para minimizar custo, mas o Free **não é uma restrição definitiva do produto**. Segurança, confiabilidade e escalabilidade não são sacrificadas para permanecer no Free; a arquitetura migra para o **Workers Paid sem reescrita** (§9).

Valores verificados na documentação oficial em **27/11/2026**. Revalidar antes de cada fase.

Legenda:

- **[DOC]** — afirmado na documentação oficial;
- **[MEDIDO-LOCAL]** — medido na máquina do desenvolvedor/CI (Node, miniflare, D1 local). **Não** vale para custo D1 nem CPU do Worker;
- **[MEDIDO-DEV]** — medido na conta Cloudflare de dev/staging (Worker e D1 remotos de desenvolvimento);
- **[MEDIDO-PROD]** — medido em produção, com tráfego real (só após o lançamento);
- **[HIPÓTESE]** — estimativa ainda não medida. **Nenhuma hipótese é capacidade garantida.**

Uma hipótese só muda de etiqueta com evidência arquivada (arquivo de resultados do spike ou relatório de teste), citada ao lado do número. Regras completas em [F1_PLAN.md §0](F1_PLAN.md#0-níveis-de-evidência).

> **Cotas por conta:** os limites diários e de cron valem para a conta inteira, somando todos os Workers e bases. A produção fica em conta própria, separada de dev/staging (ADR-020, aprovado).

## 1. Limites relevantes

| Produto | Limite Free | Fonte |
|---|---|---|
| Workers | 100.000 requests/dia (reset 00:00 UTC; excedente → erro 1027) | [DOC] workers/platform/limits |
| Workers | **10 ms de CPU por request HTTP** | [DOC] idem |
| **Cron Triggers** | **10 ms de CPU por execução**; duração (wall clock) até 15 min; **5 crons por conta** | [DOC] idem ("CPU time per Cron Trigger: 10 ms") |
| Workers | 50 subrequests/request; 128 MB de memória; 64 MiB de tamanho | [DOC] idem |
| Static assets | Requests **grátis e ilimitados**; rotas em `run_worker_first` invocam o Worker (contam) | [DOC] workers/static-assets/billing-and-limitations |
| D1 | 10 bases/conta; **500 MB por base**; 5 GB no total | [DOC] d1/platform/limits |
| D1 | 5 milhões de linhas lidas/dia; **100.000 linhas escritas/dia**; ao estourar, queries falham até 00:00 UTC | [DOC] d1/platform/pricing |
| D1 | 50 queries por invocação (um `batch()` conta como 1); `batch()` é transação com rollback; FKs aplicadas por padrão | [DOC] d1/platform/limits, d1/worker-api, d1/sql-api/foreign-keys |
| KV | 100.000 leituras/dia; **1.000 escritas/dia**; 1 escrita/s por chave | [DOC] kv/platform/limits |
| Queues | Disponível no Free; **10.000 operações/dia**; retenção fixa de 24 h; lote máximo do consumidor = 100 mensagens; até 100 retries | [DOC] queues/platform/pricing, limits |
| Queues | Operação = cada 64 KB escrito, lido ou apagado, **por mensagem**; mensagem típica = 3 operações (+1 leitura por retry) | [DOC] queues/platform/pricing |
| Queues | CPU do consumidor no Free: a página de Queues fala em padrão de 30 s, a de Workers dá 10 ms ao Free | **[HIPÓTESE] conflito na doc → spike 12** |
| Durable Objects | Só backend SQLite; 100.000 requests/dia; 13.000 GB-s/dia | [DOC] durable-objects/platform/pricing |
| Cloudflare for SaaS | **100 custom hostnames grátis**, US$ 0,10/mês cada adicional; sem apex e sem curinga | [DOC] cloudflare-for-saas/plans |
| Rate limiting binding | Disponibilidade no Free não declarada | **[HIPÓTESE] → spike 2** |
| PBKDF2 no workerd | Teto padrão de **100.000 iterações**; PR #7550 (aberto em 26/09/2026) propõe 1 milhão | [DOC] github.com/cloudflare/workerd/pull/7550 — aplicação em produção a confirmar no spike 1 |

## 2. Capacidade do D1 — memória de cálculo

Tudo nesta seção é **[HIPÓTESE]** até os spikes 8/9 (regra de cobrança) e a instrumentação da F4 (custo real por operação). Os números servem para dimensionar e decidir; **não são capacidade garantida**.

### 2.1 Regra de cobrança assumida

- [DOC] 100.000 linhas escritas e 5.000.000 lidas por dia, por conta.
- **[HIPÓTESE H1]** INSERT ou DELETE de uma linha = 1 (linha da tabela) + 1 por índice da tabela (incluindo o índice da PK em tabelas com rowid). Índice parcial só conta se a linha pertence ao subconjunto.
- **[HIPÓTESE H2]** UPDATE = 1 + 1 por índice cuja coluna mudou (inclusive entrar ou sair de um índice parcial).
- **[HIPÓTESE H3]** `WITHOUT ROWID` elimina o índice separado da PK (a PK é a própria tabela).
- **[HIPÓTESE H4]** Leitura = linhas efetivamente varridas (por índice ou tabela). Busca por PK para checar FK ou unicidade conta ~1 linha.

### 2.2 Parâmetros do cenário

| Símbolo | Significado | Valor |
|---|---|---|
| D | Duração do serviço | 60 min |
| G | Granularidade | 15 ou 5 min |
| R | Recursos por agendamento | 2 (profissional + cadeira) |
| S = D/G | Slots por recurso | 4 (G15) / 12 (G5) |
| O = S × R | Linhas de ocupação | **8 (G15) / 24 (G5)** |
| w | Escritas por linha de ocupação | 2 com rowid (linha + PK), 1 se H3 |

PK de `resource_occupancy`: `(tenant_id, resource_id, slot_start)` (ADR-003); nenhum índice secundário.

### 2.3 Custo unitário por tabela (H1/H2)

| Operação | Composição | Linhas |
|---|---|---|
| INSERT `appointments` | linha + PK + (unit, starts_at) + (customer, starts_at) + token | 5 |
| …com hold (parcial `held`) | +1 | 6 |
| INSERT `appointment_resources` | linha + PK + (resource) | 3 |
| INSERT `resource_occupancy` | linha + PK | 2 (1 se H3) |
| DELETE `resource_occupancy` | linha + PK | 2 (1 se H3) |
| INSERT `customers` (novo) | linha + PK + (phone) | 3 |
| INSERT `outbox` | linha + PK + parcial `pending` | 3 |
| Despacho de 1 mensagem | claim: UPDATE saindo do parcial (2) + marcar `sent` (1) | 3 |
| Cancelar mensagem agendada | UPDATE saindo do parcial | 2 |
| DELETE `outbox` (retenção) | linha + PK | 2 |
| UPDATE `appointments` sem coluna indexada | linha | 1 |
| UPDATE `appointments` saindo do parcial `held` | linha + parcial | 2 |
| UPDATE `appointments` mudando `starts_at` | linha + 2 índices com `starts_at` | 3 |
| INSERT `audit_logs` | linha + PK + (tenant, at) | 3 |
| INSERT `payments` / `payment_transactions` / `refunds` | linha + PK + 1 índice | 3 cada |
| INSERT `webhook_events` | linha + PK `(provider, event_id)` | 2 |

### 2.4 Escritas por operação

Auditoria de ação da equipe ponderada em 50% (metade das ações é feita pela equipe) = 1,5.

| # | Operação | Fórmula | G15 | G5 |
|---|---|---|---|---|
| A | **Criação** (automática, cliente novo, confirmação + lembrete) | 5 + 2×3 + 2·O + 3 + 2×3 = 20 + 2·O | **36** | **68** |
| B | **Alteração** sem mudar horário (observação, status de atendimento) | 1 + 1,5 | **2,5** | **2,5** |
| C | **Cancelamento** | UPDATE 1 + DELETE 2·O + lembrete cancelado 2 + aviso 3 + audit 1,5 = 7,5 + 2·O | **23,5** | **55,5** |
| D | **Reagendamento** | UPDATE `starts_at` 3 + DELETE 2·O + INSERT 2·O + lembrete antigo 2 + novo 3 + aviso 3 + audit 1,5 = 12,5 + 4·O | **44,5** | **108,5** |
| E | **Expiração** de hold (job) | UPDATE saindo do parcial 2 + DELETE 2·O + aviso 3 = 5 + 2·O | **21** | **53** |
| F | **Notificações** — despacho por mensagem | 3 (+2 por retentativa) | **3** | **3** |
| G | **Limpeza** de ocupação (retenção) | DELETE 2·O | **16** | **48** |
| H | **Limpeza** de outbox (retenção) | 2 por mensagem | **2/msg** | **2/msg** |
| I | Conclusão / não compareceu | UPDATE 1 | **1** | **1** |
| J | Aprovação manual (equipe aprova) | UPDATE saindo do parcial 2 + audit 3 | **5** | **5** |
| K | Pagamento online confirmado | `payments` 3 + transação 3 + `webhook_events` 2 + UPDATE pagamento 1 + UPDATE agendamento 2 | **11** | **11** |
| L | Reembolso concluído (ADR-031) | `refunds` 3 + UPDATE reserva em `payments` 1 + `webhook_events` 2 + UPDATE reembolso 2 + transação 3 + aviso 3 + despacho 3 | **17** | **17** |

### 2.5 Ciclo de vida completo por cenário

Cada cenário soma todas as escritas que um agendamento gera do nascimento à limpeza (inclusive as que acontecem dias depois).

| Cenário | Composição | G15 | G5 |
|---|---|---|---|
| S1 Confirmado e concluído | A 36/68 + 2 despachos 6 + I 1 + G 16/48 + H 2×2 = 4 | **63** | **127** |
| S2 Cancelado | A + 1 despacho (confirmação) 3 + C + H 3×2 = 6 (ocupação já removida no cancelamento) | **68,5** | **132,5** |
| S3 Reagendado uma vez e concluído | A + 1 despacho 3 + D + 1 despacho (aviso) 3 + 1 despacho (novo lembrete) 3 + I 1 + G + H 4×2 = 8 | **114,5** | **242,5** |
| S4 Aprovação manual e concluído | A com hold 21+2·O (4 mensagens: recebida, nova solicitação para a equipe, aprovado, lembrete = 12) = 27+2·O + J 5 + 4 despachos 12 + I 1 + G + H 4×2 = 8 | **85** | **149** |
| S5 Hold expirado sem pagamento | INSERT com hold 6 + 6 + 2·O + 3 + 1 mensagem (link de pagamento) 3 = 18+2·O; + E + 2 despachos 6 + H 2×2 = 4 | **65** | **129** |
| S6 Pagamento online e concluído | 18+2·O + K 11 + confirmação 3 + lembrete 3 + 3 despachos 9 + I 1 + G + H 3×2 = 6 | **83** | **147** |
| S7 Pagamento tardio reembolsado | S5 + K 11 + L 17 | **93** | **157** |

Checagem do S1 em G5: 68 + 6 + 1 + 48 + 4 = 127 ✓.

### 2.6 Média ponderada e capacidade — [HIPÓTESE]

Mix assumido: S1 50%, S2 15%, S3 10%, S4 15%, S5 3%, S6 6%, S7 1%.

| Cenário | Peso | G15 | G5 |
|---|---|---|---|
| S1 | 0,50 | 31,50 | 63,50 |
| S2 | 0,15 | 10,28 | 19,88 |
| S3 | 0,10 | 11,45 | 24,25 |
| S4 | 0,15 | 12,75 | 22,35 |
| S5 | 0,03 | 1,95 | 3,87 |
| S6 | 0,06 | 4,98 | 8,82 |
| S7 | 0,01 | 0,93 | 1,57 |
| **Escritas por agendamento** | | **≈ 73,8** | **≈ 144,2** |

Reserva de 25% da cota diária para o que não é agendamento (autenticação, cadastros, provisionamento, jobs, auditoria): 75.000 escritas/dia para agendamentos.

| Variante | Escritas/agendamento | Agendamentos/dia (conta de produção inteira) |
|---|---|---|
| G15, rowid | 73,8 | **≈ 1.020** (75.000 ÷ 73,8 = 1.016) |
| G5, rowid | 144,2 | **≈ 520** (75.000 ÷ 144,2 = 520) |
| G15, `WITHOUT ROWID` na ocupação (H3) | 73,8 − 2,2·8 = 56,2 | ≈ 1.330 |
| G5, `WITHOUT ROWID` na ocupação (H3) | 144,2 − 2,2·24 = 91,4 | ≈ 820 |

O fator 2,2 é o número médio de operações de ocupação por linha no mix (insert + delete = 2; reagendamento = 4): 0,50·2 + 0,15·2 + 0,10·4 + 0,15·2 + 0,03·2 + 0,06·2 + 0,01·2 = 2,2.

Valores de regime permanente: escritas de limpeza ocorrem até 90 dias depois, mas, com volume estável, a soma diária é a mesma.

### 2.7 Leituras — memória de cálculo [HIPÓTESE]

Parâmetros: unidade com 5 profissionais e 5 cadeiras (10 recursos candidatos), expediente de 10 h, 60% de ocupação.

| Item | Fórmula | G15 | G5 |
|---|---|---|---|
| Slots ocupados por recurso por dia | 10 h × (60/G) × 0,6 | 24 | 72 |
| Linhas de ocupação lidas numa consulta de disponibilidade (1 dia) | 10 recursos × slots ocupados | 240 | 720 |
| Jornadas, exceções, serviço, requisitos | estimado | ~40 | ~40 |
| **Leituras por consulta de disponibilidade** | | **~280** | **~760** |
| Consultas por visitante (3 dias vistos) | 3 × | 840 | 2.280 |
| Visitantes por agendamento concluído (conversão 20%) | ×5 | **4.200** | **11.400** |
| Reserva (checagens de PK, FKs, hold vencido) | ~O + 10 | ~18 | ~34 |
| Painel da equipe por agendamento (agenda do dia, detalhes) | estimado | ~100 | ~100 |
| **Leituras por agendamento** | | **≈ 4.300** | **≈ 11.500** |

Capacidade de leitura com 25% de reserva (3,75 milhões/dia): **G15 ≈ 870 agendamentos/dia (3.750.000 ÷ 4.318); G5 ≈ 325/dia (3.750.000 ÷ 11.534).**

> **Conclusão [HIPÓTESE]:** com tráfego público realista, **a leitura pode limitar antes da escrita**, especialmente em G5. Mitigação prevista: cache de disponibilidade pública por unidade/dia na Cache API (TTL de 30–60 s, chave com versão incrementada a cada reserva naquela unidade/dia), o que reduz drasticamente as leituras repetidas. Eficácia a medir na F4.

Outras leituras fixas:

| Fonte | Estimativa | Controle |
|---|---|---|
| Resolução de tenant | ~1–2 linhas por request sem cache; ~0 com cache | Memória + Cache API |
| Dispatcher da outbox | até `:janela` linhas por execução → 200 × 1.440 ≈ 288 mil/dia no pior caso | §5 |
| Jobs de manutenção | lotes limitados | `job_state` |

### 2.8 Capacidade combinada [HIPÓTESE]

| Granularidade | Limite por escrita | Limite por leitura (sem cache de disponibilidade) | Gargalo |
|---|---|---|---|
| G15 | ≈ 1.020/dia | ≈ 870/dia | leitura |
| G5 | ≈ 520/dia | ≈ 325/dia | leitura |

Estes números orientam o gatilho de migração (§8). Não constituem promessa comercial.

### 2.9 Plano de medição

| Medição | Quando | Como |
|---|---|---|
| H1–H4 | Spikes 8 e 9 (F1) | Migrations de teste na conta dev; operações isoladas; registrar `meta.rows_written` e `meta.rows_read` → **[MEDIDO-DEV]** |
| Custo real por operação (tabela 2.4) | F4 | Testes instrumentados executados **contra o D1 remoto de dev**, somando `rows_written`/`rows_read` por caso de uso → [MEDIDO-DEV]. Execuções no D1 local servem só para conferir a lógica, não para promover hipóteses de custo |
| Mix real e conversão | Piloto / produção | GraphQL Analytics + contagem de eventos por tipo → [MEDIDO-PROD] |

## 3. Medidas de economia

| Medida | Efeito |
|---|---|
| Granularidade padrão 15 min | ~2× menos escritas que G5 por agendamento (tabela 2.6) |
| `resource_occupancy` sem índice secundário | Evita +1 por linha de ocupação |
| PK composta `(tenant_id, id)` em vez de PK + UNIQUE | −1 índice por tabela |
| Índices parciais para holds, outbox pendente e reembolsos pendentes | Só o subconjunto paga o índice |
| Lembretes como outbox agendada | Nenhuma varredura periódica |
| Sucesso de notificação na própria outbox; log só de falha | −1 linha + índices por envio |
| Sessão sem sliding expiry | Evita escrita por request autenticado |
| Cache de tenant e de disponibilidade pública | Poupa leituras |
| Retenção e limpeza em lotes | Controla os 500 MB (limpeza também custa escrita e está na tabela 2.4) |
| Limites por plano | Um tenant não esgota a cota compartilhada |

## 4. CPU (10 ms por request e por execução de cron)

| Ponto de risco | Mitigação |
|---|---|
| Autenticação | Sem hash de senha no Free (ADR-012); passkeys e HMAC são baratos — [HIPÓTESE], spike 1 |
| Disponibilidade com muitos recursos/dias | Por dia e unidade; cache |
| Cron | Agendador limitado (§5) |
| Validação de config | Zod uma vez por isolate |
| Payloads grandes | Limite de tamanho de body |

`performance.now()` só avança em I/O: **não dá para medir CPU dentro do Worker**. Lotes são limitados por contagem e calibrados pela CPU observada no dashboard (spike 11). Os tamanhos de lote são **variáveis de configuração** (§9).

## 5. Cron e processamento assíncrono (ADR-027)

**Premissa:** uma execução de cron tem 10 ms de CPU no Free. Nunca se depende de uma execução para drenar a outbox ou concluir um job.

- Um cron por ambiente (`* * * * *`), dentro do limite de 5 por conta.
- Cada execução roda o **dispatcher da outbox** (lote pequeno) e **um job de manutenção** em rodízio (`minuto mod nº de jobs`).
- Lote limitado por contagem (`OUTBOX_BATCH_SIZE`, ex.: 10; valor final pelo spike 11). Espera de I/O não consome CPU.
- **Claim com lease:**
  ```sql
  UPDATE outbox SET status='processing', lease_until=:now+300000, attempts=attempts+1
  WHERE id IN (… seleção justa …) AND status='pending' AND next_attempt_at <= :now
  RETURNING id, tenant_id, type, payload_json;
  ```
  Envio com chave de idempotência = `outbox.id` quando o provedor aceita; `sent` ao concluir; falha → `pending` com backoff exponencial até `max_attempts` → `failed`. Lease vencido → elegível de novo. Garantia: **pelo menos uma vez**.
- **Distribuição justa com leitura limitada:**
  ```sql
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY next_attempt_at) AS rn
    FROM (SELECT id, tenant_id, next_attempt_at FROM outbox
          WHERE status='pending' AND next_attempt_at <= :now
          ORDER BY next_attempt_at LIMIT :janela)          -- ex.: 200, via índice parcial
  ) WHERE rn <= :por_tenant ORDER BY rn LIMIT :n
  ```
  Máximo de `:por_tenant` (ex.: 2) mensagens por tenant por execução, dentro da janela. O limite diário de notificações do plano é aplicado **na criação da outbox** (excedentes nascem `cancelled`), o que impede backlog gigante de um tenant.
- **Progresso** em `control.job_state` (cursor + lease) para jobs que percorrem coleções.
- **Throughput teórico só com cron:** 1.440 execuções × 10 ≈ 14 mil mensagens/dia — acima do que o D1 comporta no Free; o gargalo é o D1.
- **Cloudflare Queues quando adequado:** o cron reivindica e publica IDs; o consumidor envia. ~3.300 mensagens/dia no Free (3 operações/mensagem). Desligado por padrão (`NOTIFICATIONS_VIA_QUEUE=false`); depende do spike 12.

## 6. Autenticação e CPU

| Medição | Valor | Fonte |
|---|---|---|
| OWASP: PBKDF2-HMAC-SHA256 | 600.000 iterações | [DOC] OWASP Password Storage Cheat Sheet |
| OWASP: Argon2id mínimo | 19 MiB, t=2, p=1 | [DOC] idem |
| PBKDF2 WebCrypto, Node 24, i7-13700H | 10k: 2,5 ms · 50k: 11,4 ms · 100k: 22,6 ms · 210k: 49,6 ms · 310k: 75,3 ms · **600k: 147,5 ms** (mediana de 7) | [MEDIDO-LOCAL], 27/11/2026 — indicativo; não substitui a medição de CPU no Worker |
| Iterações em 10 ms (mesma máquina) | ≈ 44.000 | [MEDIDO-LOCAL], derivado |
| Teto padrão do workerd | 100.000 | [DOC] PR workerd #7550 |
| CPU no Worker Free | — | spike 1 |

Conclusão: hash de senha com parâmetros OWASP não é viável no Free. Estratégia em [AUTHENTICATION.md](AUTHENTICATION.md) (hipótese, ADR-012/029).

## 7. Degradação controlada

Quando a cota diária estourar (reset 00:00 UTC = 21:00 em Brasília):

- API retorna `PLATFORM_QUOTA_EXCEEDED` (503).
- Painel exibe aviso; página pública desabilita a reserva e mostra contato do estabelecimento.
- Requests acima de 100k/dia recebem erro 1027 (fora do controle da aplicação); assets continuam servidos.

## 8. Gatilhos para migrar ao Workers Paid (US$ 5/mês)

Migrar quando **qualquer** condição ocorrer:

- Escritas ou leituras D1 > 60% da cota diária por 7 dias seguidos.
- Requests Worker > 60% da cota diária por 7 dias seguidos.
- `DB_TENANT` > 350 MB.
- CPU excedida > 0,1% dos requests ou execuções de cron.
- Primeiro cliente pagante com volume previsto acima da capacidade estimada (§2.8).
- **Qualquer requisito de segurança ou confiabilidade que o Free não atenda** (ex.: senha com hash OWASP exigida por cliente).

Monitoramento: GraphQL Analytics API da Cloudflare.

## 9. Portabilidade Free → Paid (ADR-032)

A migração deve ser **configuração + deploy**, nunca reescrita.

| Aspecto | No Free | No Paid | Como a troca acontece |
|---|---|---|---|
| Tamanhos de lote do cron/dispatcher | pequenos (spike 11) | maiores | variáveis `OUTBOX_BATCH_SIZE`, `JOB_BATCH_SIZE`, `OUTBOX_WINDOW` |
| Queue de notificações | desligada | ligada se útil | `NOTIFICATIONS_VIA_QUEUE` + binding no `wrangler.jsonc` |
| Senha como fator adicional | indisponível | opcional (Argon2id) | flag `PASSWORD_LOGIN_ENABLED` + migration aditiva |
| Limites por plano | apertados | maiores | tabela `plan_limits` |
| Bases D1 | 500 MB | 10 GB [DOC a reconfirmar] | sem mudança de código; sharding via `db_shard` se preciso |
| Cron | 1/min, 10 ms | mesma frequência, CPU maior | só config |

Regras para manter a portabilidade:

- Nenhum algoritmo depende de "caber em 10 ms" para estar **correto**; o Free só afeta tamanho de lote e vazão.
- Nenhum limite numérico do Free fica fixo no código; todos vêm de config ou `plan_limits`.
- Testes rodam com lotes mínimos (1–2) para provar que o processamento converge em várias execuções.

## 10. Custos fora do Workers

| Item | Custo |
|---|---|
| Domínios de produção e staging | registro anual |
| Custom hostnames > 100 | US$ 0,10/mês cada |
| E-mail transacional | conforme provedor (pendente de escolha); necessário antes do primeiro staging com login real |
| WhatsApp oficial | cobrança por conversa da Meta/BSP (F5) |
| Gateway de pagamento | taxas por transação (F6) |
