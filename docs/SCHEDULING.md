# Motor de agendamento

## 1. Princípios

1. **A invariante "sem sobreposição" vive no banco**, não na aplicação nem no frontend.
2. Consulta de disponibilidade é sugestão; a gravação transacional é a verdade.
3. Profissional é um recurso (`type = professional`) **único no tenant**, mesmo atuando em várias unidades. Salas, cadeiras e equipamentos usam o mesmo mecanismo e pertencem a uma unidade.
4. Aprovação, pagamento e ocupação são **dimensões separadas** do agendamento (ADR-022).
5. Expiração nunca depende do cron rodar: prazos vencidos são tratados como vencidos no momento da leitura e da gravação. O cron só faz limpeza e notificações.
6. Lógica de cálculo é pura (`packages/domain`), testável sem banco.

## 2. Profissionais multiunidade (ADR-021)

- Um profissional = **um** registro em `resources` (`type = professional`, `unit_id = NULL`), opcionalmente ligado a um `users.id`.
- `resource_units` declara em quais unidades ele pode atender.
- `resource_schedules` define a jornada **por unidade**: `(resource_id, unit_id, weekday, start_local, end_local)`, na timezone da unidade.
- A ocupação é chaveada por `resource_id` e não por unidade. Um agendamento na Unidade Centro às 10:00 ocupa o profissional; uma tentativa na Unidade Mooca às 10:00 viola a mesma PK e falha. **Não existe identidade por unidade que permita agendamento simultâneo.**
- Regras de validação (serviço de aplicação):
  - jornadas do mesmo profissional em unidades diferentes não podem se sobrepor no mesmo dia;
  - reservar na unidade X exige que o horário caia numa jornada do profissional **na unidade X**;
  - deslocamento entre unidades: fora do escopo do MVP; o intervalo entre jornadas é responsabilidade de quem monta a escala.
- Recursos físicos (`room`, `chair`, `equipment`, `custom`) têm `unit_id NOT NULL` e jornada herdada da unidade, salvo exceções.

### 2.1 Concorrência na edição de jornadas (ADR-030)

Problema: dois gerentes (unidades Centro e Mooca) editam ao mesmo tempo a jornada do mesmo profissional. Cada um valida "sem sobreposição" contra o estado que leu; sem proteção, ambos gravam e a jornada final fica sobreposta.

**Garantia no banco — trava de revisão por recurso:**

- Tabela `resource_schedule_revisions (tenant_id, resource_id, revision)` com **PK `(tenant_id, resource_id, revision)`**.
- Toda alteração de jornada **ou** de exceção com unidade (`availability_exceptions` de recurso) segue:
  1. ler a revisão atual `R` e a jornada completa do profissional em **todas** as unidades;
  2. validar na aplicação (domínio puro): sem sobreposição entre unidades, horários dentro do expediente de cada unidade, unidades permitidas em `resource_units`;
  3. gravar num único `db.batch()`: `INSERT resource_schedule_revisions (…, R + 1)` + alterações da jornada + `audit_logs`.
- Se outra edição gravou `R + 1` antes, o INSERT viola a PK e **o batch inteiro sofre rollback** → `409 SCHEDULE_REVISION_CONFLICT`; a UI recarrega a jornada e mostra o que mudou.
- Resultado: as edições da jornada de um profissional são **serializadas**, e cada uma foi validada contra o estado exato sobre o qual grava. A sobreposição entre unidades não pode surgir por concorrência.
- Custo: 2 escritas extras por edição (linha + PK) [HIPÓTESE]; edições de jornada são raras. Revisões antigas podem ser compactadas pela limpeza de retenção (manter as últimas 50).
- Regra de código: só o repositório de jornadas escreve em `resource_schedules`/exceções de recurso (lint + teste que falha se houver outro caminho de escrita).

**Garantias por camada:**

| Garantia | Quem garante |
|---|---|
| Duas edições concorrentes da mesma jornada não gravam ambas | Banco (PK da revisão + rollback do batch) |
| Jornada sem sobreposição entre unidades | Aplicação, validando contra uma revisão que o banco garante ser a atual no momento da gravação |
| Profissional nunca reservado em dois lugares ao mesmo tempo | Banco (PK de `resource_occupancy`), independente da jornada |
| Agendamento dentro da jornada | Aplicação: validação na reserva + releitura pós-gravação + job de varredura; o que escapar fica **sinalizado**, nunca perdido (ver abaixo) |

**Corrida entre reserva e alteração de jornada.** Invariantes que valem em qualquer ordenamento:

1. **Nunca há reserva dupla** — garantido pela PK de `resource_occupancy`, independente da jornada.
2. **Nunca há perda silenciosa de agendamento** — mudança de jornada **nunca** cancela, move ou apaga agendamento; qualquer cancelamento exige ação explícita da equipe e gera notificação e auditoria.
3. **Todo agendamento futuro fora da jornada vigente fica sinalizado** (`appointments.needs_review = 1`) e aparece numa lista de revisão da equipe.

Mecanismo para a invariante 3:

- Cada `appointment_resources` de profissional grava a **revisão de jornada usada na validação** (`schedule_revision`).
- **Após gravar uma reserva**, o serviço relê a revisão atual do profissional; se for maior que a usada, revalida na hora contra a jornada atual e marca `needs_review` se estiver fora.
- **Após gravar uma nova revisão**, o serviço marca os agendamentos futuros fora da nova jornada (síncrono para o profissional editado) e agenda o job de varredura.
- **Job de varredura** (lotes limitados, idempotente): percorre agendamentos futuros cujo `schedule_revision` é menor que a revisão atual do profissional, revalida e marca; depois atualiza o `schedule_revision`. Cobre o caso em que o processo morre entre a gravação e a verificação.
- Ao reduzir uma jornada com agendamentos futuros no trecho removido, a UI mostra a lista e exige confirmação; a confirmação não cancela nada.

**Ordenamentos e resultados esperados:**

| Ordenamento | O que acontece | Resultado |
|---|---|---|
| **A. Reserva antes da alteração** (reserva gravada; depois a jornada remove aquele trecho) | Alteração grava revisão R+1; marcação síncrona encontra o agendamento fora da jornada | Agendamento **preservado** e confirmado, com `needs_review = 1`; a UI avisou antes de salvar; nenhum cancelamento |
| **B. Alteração antes da reserva** (revisão R+1 gravada; depois chega pedido de reserva no trecho removido) | A reserva valida contra a jornada atual (R+1) | Reserva **recusada** (`OUTSIDE_SCHEDULE`) sem gravar nada; reserva no novo trecho (outra unidade) é aceita |
| **C. Intercalado** (reserva lê R e valida; alteração grava R+1; reserva grava com `schedule_revision = R`) | Reserva grava (sem conflito de ocupação); a releitura pós-gravação vê R+1 e revalida | Agendamento preservado com `needs_review = 1` no mesmo request; se o processo morrer antes da releitura, o job de varredura marca nas execuções seguintes |
| **D. Reservas concorrentes do mesmo profissional em duas unidades durante a alteração** | Duas reservas no mesmo horário | Exatamente 1 grava (PK da ocupação); a outra recebe `SLOT_TAKEN` |

**Testes concorrentes (trava de revisão na F1, critério A11; ordenamentos com reserva na F4, quando o fluxo de reserva existir):**

| Cenário | Resultado esperado | Fase |
|---|---|---|
| Duas edições simultâneas da jornada do mesmo profissional, em unidades diferentes, com sobreposição | Exatamente 1 sucesso; a outra recebe `SCHEDULE_REVISION_CONFLICT`; a jornada final não tem sobreposição | F1 (A11) |
| Duas edições simultâneas sem sobreposição | 1 sucesso + 1 conflito; o retry da segunda (após recarregar) tem sucesso | F1 (A11) |
| 10 edições simultâneas partindo da mesma revisão inicial `R0` | 1 vencedora + 9 conflitos; revisão vai a `R0 + 1`; `resource_schedules` idêntico ao da vencedora, sem linhas das perdedoras; retry de uma perdedora após recarregar a revisão → sucesso (`R0 + 2`) | F1 (A11) |
| **Ordenamento A** — reserva confirmada, depois alteração que remove o trecho | Agendamento existe, `status` inalterado, `needs_review = 1`; zero cancelamentos; zero linhas de ocupação removidas | F4 |
| **Ordenamento B** — alteração gravada, depois reserva no trecho removido | `OUTSIDE_SCHEDULE`; nenhuma linha gravada (agendamento, ocupação, outbox) | F4 |
| **Ordenamento C** — intercalação forçada (hook de teste entre validação e gravação da reserva) | Agendamento gravado com `needs_review = 1` ao fim do request | F4 |
| **Ordenamento C com falha** — processo interrompido após gravar a reserva e antes da releitura | Após N execuções do job de varredura (lote = 1), `needs_review = 1` | F4 |
| **Ordenamento D** — duas reservas simultâneas do mesmo profissional em unidades diferentes durante a alteração | Exatamente 1 reserva | F4 |
| **Propriedade final** (todos os cenários acima, após convergência do job) | `count(agendamentos futuros fora da jornada vigente AND needs_review = 0) = 0`; `count(ocupações duplicadas) = 0`; contagem de agendamentos antes = depois (exceto os recusados no B) | F4 |
| Exceção de recurso + edição de jornada simultâneas | Serializadas pela mesma revisão | F3 |
| Profissional de outro tenant com o mesmo `resource_id` forjado | Rejeitado (FK composta + escopo do repositório) | F1 |

- Permissões por unidade continuam valendo: gerente da Unidade Centro vê a agenda do profissional **apenas** nos blocos da Centro; os blocos de outras unidades aparecem como "ocupado" sem detalhes.

## 3. Ocupação por slots discretos

- Cada tenant tem `slot_granularity_min` (padrão **15**; opções 5/10/15). Fixo após o primeiro agendamento.
- Um agendamento ocupa, para **cada recurso** envolvido, os slots que cobrem `[starts_at − buffer_before, ends_at + buffer_after)`, arredondados para fora da grade.
- `resource_occupancy` com **PK `(tenant_id, resource_id, slot_start)`** (ADR-003, revisado), sem índices secundários. Para liberar, o serviço recalcula os slots do agendamento e apaga por faixa de PK (`tenant_id = ? AND resource_id = ? AND slot_start BETWEEN ? AND ?`), sem índice por `appointment_id`, para economizar escrita (CLOUDFLARE_LIMITS §2).
- O `tenant_id` na PK não muda a garantia anti-conflito (o `resource_id` já é único e nunca muda de tenant), mas: (a) toda operação na ocupação passa a exigir o tenant; (b) a PK serve de base para as FKs compostas `(tenant_id, resource_id) → resources` e `(tenant_id, appointment_id) → appointments`; (c) prepara o sharding por tenant.
- Invariante: **existem linhas de ocupação ⇔ `occupancy_state = held | occupied`**.

Exemplo (granularidade 15, corte 40 min + buffer 5, barbeiro B + cadeira C, 10:00): ocupa 10:00, 10:15 e 10:30 para B e para C, ou seja, 6 linhas.

## 4. Ciclo de vida (ADR-022)

O agendamento tem quatro campos independentes:

| Campo | Valores | Significado |
|---|---|---|
| `status` | `requested`, `confirmed`, `cancelled`, `expired`, `completed`, `no_show` | Ciclo comercial |
| `approval_status` | `not_required`, `pending`, `approved`, `rejected`, `expired` | Decisão da equipe |
| `payment_status` | `not_required`, `pending`, `paid`, `refund_pending`, `partially_refunded`, `refunded`, `failed`, `expired` | Resumo derivado de `payments` e `refunds` (§4.6) |
| `occupancy_state` | `held`, `occupied`, `released` | Se ocupa a agenda |

Campos de prazo: `approval_expires_at`, `payment_expires_at` e `occupancy_expires_at` (este é igual ao prazo ativo, `NULL` quando `occupied`).

### 4.1 Regras

- **Confirmar** exige `approval_status ∈ {not_required, approved}` **e** `payment_status ∈ {not_required, paid}`.
- Enquanto alguma condição estiver pendente: `status = requested`, `occupancy_state = held`, com prazo.
- **Ordem quando há aprovação manual e pagamento antecipado:** primeiro a aprovação, depois a cobrança. O cliente não paga antes de ser aceito, o que evita reembolsos por recusa.
- Na UI, "Pendente" = `requested`.

### 4.2 Prazos (configuráveis por tenant, com limites da plataforma)

| Prazo | Padrão | Faixa | Cálculo |
|---|---|---|---|
| Aprovação manual | 24 h | 1–72 h | `min(created_at + prazo, starts_at − antecedência mínima)` |
| Reserva aguardando pagamento | 15 min | 10–60 min | `min(início da cobrança + prazo, starts_at − antecedência mínima)` |

Se a solicitação chega tão perto do horário que o prazo calculado já venceu, ela é recusada na criação com mensagem clara.

### 4.3 Transições

| Evento | status | approval | payment | occupancy |
|---|---|---|---|---|
| Criação, tudo automático e gratuito | `confirmed` | `not_required` | `not_required` | `occupied` |
| Criação com aprovação manual | `requested` | `pending` | conforme política | `held` (prazo da aprovação) |
| Aprovação, sem pagamento | `confirmed` | `approved` | `not_required` | `occupied` |
| Aprovação, com pagamento | `requested` | `approved` | `pending` | `held` (prazo do pagamento) |
| Criação sem aprovação, com pagamento | `requested` | `not_required` | `pending` | `held` (prazo do pagamento) |
| Pagamento confirmado dentro do prazo | `confirmed` | — | `paid` | `occupied` |
| Recusa | `cancelled` | `rejected` | — | `released` |
| Prazo de aprovação vencido | `expired` | `expired` | — | `released` |
| Prazo de pagamento vencido | `expired` | — | `expired` | `released` |
| Cancelamento (cliente/equipe) | `cancelled` | — | reembolso conforme política | `released` |
| Reagendamento | inalterado | inalterado | inalterado | troca atômica dos slots |
| Concluído / não compareceu | `completed` / `no_show` | — | — | `occupied` (histórico; limpeza por retenção) |

Toda transição que muda `occupancy_state` grava ou apaga as linhas de ocupação **no mesmo `db.batch()`**.

### 4.4 Expiração sem depender do cron

- **Na reserva:** antes do batch, o serviço identifica os agendamentos com hold vencido que ocupam os slots alvo (consulta na ocupação + `appointments.occupancy_expires_at < now`). O batch **libera o hold vencido inteiro** — todos os slots de todos os recursos daquele agendamento, recalculados a partir de `appointment_resources` e dos horários, apagados por faixa de PK (`tenant_id = ? AND resource_id = ? AND slot_start BETWEEN ? AND ?`, já que não há índice por `appointment_id`) — e marca esse agendamento como `expired`/`released` (com o prazo correspondente `expired`), tudo no mesmo batch da nova reserva. Ordem e guardas dentro do batch: (a) `UPDATE appointments … WHERE id = :antigo AND occupancy_state = 'held' AND occupancy_expires_at < :now` (não atinge um hold que acabou de ser confirmado ou pago); (b) `DELETE FROM resource_occupancy WHERE tenant_id = ? AND resource_id = ? AND slot_start BETWEEN ? AND ? AND appointment_id = :antigo AND EXISTS (SELECT 1 FROM appointments WHERE tenant_id = ? AND id = :antigo AND occupancy_state = 'released')` — só apaga se (a) liberou de fato. Se o hold foi confirmado no meio-tempo, (a) e (b) não fazem nada, o INSERT da nova ocupação viola a PK, o batch inteiro sofre rollback e a reserva retorna `SLOT_TAKEN`. Assim a invariante "ocupação ⇔ held/occupied" se mantém.
- **Na leitura:** a disponibilidade ignora holds vencidos.
- **Na aprovação ou no pagamento:** ação sobre agendamento com prazo vencido segue o fluxo de "chegada tardia" (§4.5).
- **Cron:** em lotes limitados, muda o status de holds vencidos para `expired`, libera a ocupação e gera notificações (ver §8 e ADR-027).

### 4.5 Pagamento recebido depois da expiração (ADR-023)

Webhook `paid` chega para agendamento `expired` (ou com hold vencido ainda não varrido):

1. Idempotência: `webhook_events (provider, event_id)` UNIQUE; reentrega é ignorada.
2. Registrar a transação (`payment_transactions`) e marcar `payment_status = paid`.
3. **Tentar recuperar:** um batch que reinsere a ocupação dos slots originais.
   - **Sucesso:** `status = confirmed`, `occupancy_state = occupied`, evento `appointment.recovered` (notifica cliente e equipe).
   - **Conflito (slot já tomado) ou horário já passado:** `status = expired` mantido e **solicitação de reembolso integral automática** — cria um registro em `refunds` com `reason = late_payment_slot_unavailable` e chave de idempotência determinística `refund:late:<payment_id>` (ADR-031). `payment_status` passa a `refund_pending` e só vira `refunded` quando o reembolso estiver **concluído** pelo gateway; cliente e equipe são notificados na solicitação e na conclusão. A UI permite à equipe oferecer outro horário antes do reembolso apenas se o tenant ativar "reter pagamento tardio por até 24 h" (padrão: desligado).
4. Pagamento recebido para agendamento **cancelado** → solicitação de reembolso integral automática (`refund:cancelled:<payment_id>`).
5. Ciclo do reembolso (solicitado → em processamento → concluído | falhou), idempotência e retentativas: ver §4.6.

### 4.6 Reembolsos (ADR-031)

**Pagamento recebido ≠ reembolso concluído.** Cada reembolso é uma entidade própria em `refunds`, com ciclo independente do pagamento.

| Estado | Significado | Próximos |
|---|---|---|
| `requested` | Registrado e valor reservado no pagamento; ainda não enviado ao gateway | `processing`, `cancelled` |
| `processing` | Enviado ao gateway; aguardando confirmação (resposta síncrona ou webhook) | `succeeded`, `failed` |
| `succeeded` | Gateway confirmou o estorno | — (final) |
| `failed` | Gateway recusou ou tentativas automáticas esgotadas; **reserva de valor mantida** | `requested` (nova tentativa manual, mesma chave) ou `cancelled` (devolve a reserva) |
| `cancelled` | Desistência antes do envio (só a partir de `requested` ou `failed`) | — (final) |

Regras:

- **Valor nunca excede o pago:** `payments` tem `paid_cents` e `refund_reserved_cents` com `CHECK (refund_reserved_cents <= paid_cents)`. Criar o reembolso faz `UPDATE payments SET refund_reserved_cents = refund_reserved_cents + :valor` **no mesmo batch** do INSERT em `refunds`; se ultrapassar, o CHECK falha e o batch inteiro sofre rollback. **`failed` mantém a reserva** (o valor continua comprometido enquanto o reembolso pode ser retentado manualmente com a mesma chave); só **`cancelled` devolve a reserva**, no mesmo batch da mudança de estado. Para desistir de um `failed`, a equipe o cancela explicitamente.
- **Idempotência da solicitação:** `refunds.idempotency_key UNIQUE` por tenant.
  - Automáticos: chave determinística (`refund:late:<payment_id>`, `refund:cancelled:<payment_id>`, `refund:policy:<appointment_id>:<regra>`). Reprocessar o mesmo evento não cria segundo reembolso.
  - Manuais: a UI gera uma chave (UUID) por intenção de reembolso e a reenvia em retries de rede.
- **Idempotência no gateway:** a mesma `idempotency_key` vai no header de idempotência do provedor em **todas** as tentativas, quando o gateway suportar [HIPÓTESE — confirmar Asaas/Mercado Pago na F6]. Sem suporte: antes de reenviar, o job consulta o gateway pela referência externa para não duplicar.
- **Resposta incerta** (timeout, 5xx): permanece `processing`; job de reconciliação consulta o status no gateway com backoff até resolver. Nunca marca `succeeded` sem confirmação do gateway (resposta síncrona de sucesso ou webhook verificado).
- **Retentativas:** `attempts`, `next_attempt_at`, `last_error`; backoff exponencial, máx. 8 tentativas automáticas → `failed` + alerta no painel do tenant e no admin.
- **Estado do pagamento:** `payment_status` deriva da soma dos reembolsos: `refund_pending` (há reembolso `requested`/`processing`), `partially_refunded` (soma `succeeded` < pago), `refunded` (soma `succeeded` = pago). Webhooks de estorno do gateway atualizam `refunds` via `webhook_events` (idempotente).
- Cada mudança de estado gera `payment_transactions` (`type = refund`) e `audit_logs` quando feita pela equipe.

Mitigação na origem: criar a cobrança com expiração igual ao prazo do hold, quando o gateway suportar (Pix com vencimento). **Hipótese a confirmar na F6** para Asaas e Mercado Pago.

## 5. Reserva (um `db.batch()` transacional)

```
1. Liberar holds vencidos que tocam os slots alvo (UPDATE para expired + DELETE de TODOS os slots deles por faixa de PK) — §4.4
2. INSERT appointments
3. INSERT appointment_resources
4. INSERT resource_occupancy  × (slots × recursos)   ← conflito = PK violada = rollback
5. INSERT outbox (confirmação/solicitação + lembretes agendados com next_attempt_at)
6. INSERT audit_logs (só ações sensíveis da equipe)
```

- Violação de PK em (4) → `409 SLOT_TAKEN` com sugestão de próximos horários.
- **"Qualquer profissional":** o servidor ordena os candidatos elegíveis (menor carga no dia) e tenta o batch; em `SLOT_TAKEN`, tenta o próximo. Máximo de 3 tentativas.
- **Combos (dentista + sala):** cada requisito resolve um recurso; todos entram no mesmo batch: reserva tudo ou nada.
- **Lembretes:** criados já na reserva como linhas de outbox com `next_attempt_at = starts_at − antecedência`. Cancelar ou reagendar marca essas linhas como `cancelled` no mesmo batch. Nenhuma varredura periódica de agenda para lembretes.
- Edições concorrentes do mesmo agendamento: coluna `version` (concorrência otimista).

## 6. Disponibilidade (leitura)

```
jornada do recurso NA UNIDADE (resource_schedules) ∩ horário da unidade
  − availability_exceptions (block/holiday), + extra
  − resource_occupancy existente (ignorando holds vencidos)
  − antecedência mínima / horizonte máximo
  → slots livres onde há recursos para TODOS os requisitos do serviço
```

Leituras podem estar defasadas (cache, réplicas). A PK protege a gravação.

## 7. Recorrência (módulo `recurrence`, ADR-024)

### 7.1 Regras suportadas

| Tipo | Parâmetros | Exemplos |
|---|---|---|
| `weekly` | `interval_weeks` (1–4), `weekdays[]` | Toda segunda; segundas e quintas; quinzenal **na mesma segunda** (`interval_weeks = 2`) |
| `daily_interval` | `interval_days` (1–90) | **A cada 15 dias** (`interval_days = 15`), contados a partir da data inicial |
| `monthly` | `interval_months` (1–12), `day_of_month` (1–31) | Todo dia 10; uma vez por mês no dia 5 |

- "A cada 15 dias" **não é** "a cada 2 semanas": 15 dias desloca o dia da semana a cada ocorrência; 2 semanas = 14 dias, sempre no mesmo dia da semana. São regras distintas na UI e no modelo.
- `monthly` com `day_of_month` maior que o último dia do mês → **último dia do mês** (ex.: 31 → 30/04, 28/02 ou 29/02). Comportamento mostrado na UI ao criar.
- Fim da série: `until` (data) **ou** `count` (nº de ocorrências) **ou** sem fim.
- Datas calculadas no **calendário local da unidade**; o horário local é mantido e convertido para UTC por ocorrência (correto em mudanças de offset).
- Fora do escopo do MVP: "n-ésimo dia da semana do mês" (ex.: segunda terça-feira).

### 7.2 Materialização

- Ocorrências são **materializadas** (necessário para ocupação). Horizonte máximo de 6 meses ou 26 ocorrências; séries sem fim são estendidas por job em lotes limitados.
- `UNIQUE(series_id, occurrence_date)` impede duplicata, inclusive em reprocessamento do job de extensão.
- Cada ocorrência segue o ciclo de vida do §4 de forma independente.

### 7.3 Criação com disponibilidade parcial

1. **Preview:** o servidor calcula cada data e marca disponível ou indisponível, com o motivo.
2. O usuário confirma; para cada data indisponível pode escolher outro horário ou pular.
3. Cada ocorrência é gravada **no próprio batch**. Corrida entre o preview e a gravação vira "conflito" no relatório.
4. A série é criada com as ocorrências possíveis; as puladas ficam registradas em `appointment_series_skips` (data e motivo) para auditoria e para não serem recriadas pela extensão.

### 7.4 Edição e cancelamento

| Escopo | Edição | Cancelamento |
|---|---|---|
| **Somente esta** | Ocorrência vira exceção (`is_exception = 1`); muda horário, profissional ou serviço só nela. A regra da série não muda | Cancela só a ocorrência; a data entra em `appointment_series_skips` |
| **Esta e as futuras** | **Divide a série:** a série original recebe `until = data − 1`; cria-se uma nova série (`parent_series_id`) com a nova regra a partir da data. As ocorrências futuras da original são canceladas e as da nova, gravadas, cada uma em seu batch, com relatório de conflitos | A série recebe `until = data − 1`; as ocorrências futuras são canceladas |
| **Toda a série** | Equivale a "esta e as futuras" a partir da **próxima ocorrência não concluída**; o passado nunca é alterado | Cancela todas as ocorrências futuras não concluídas; a série fica `cancelled` |

- Exceções futuras (`is_exception = 1`) em edição "esta e as futuras" ou "toda a série": **são preservadas por padrão**; a UI oferece "sobrescrever exceções".
- Ocorrências `completed`, `no_show` ou já passadas nunca são alteradas.
- Cancelamentos em massa são executados em lotes (um batch por ocorrência ou pequenos grupos), com progresso visível; se parar no meio, o job de reconciliação continua a partir do estado salvo (`appointment_series.pending_operation`).

## 8. Jobs do motor (executados pelo agendador limitado, ADR-027)

| Job | Lote por execução | Idempotência |
|---|---|---|
| Expirar holds vencidos | até N agendamentos | `UPDATE … WHERE occupancy_state = 'held' AND occupancy_expires_at < now` |
| Estender séries sem fim | até N séries | `UNIQUE(series_id, occurrence_date)` |
| Continuar operações de série interrompidas | 1 série por vez, até N ocorrências | estado em `pending_operation` |
| Limpar ocupação histórica (> 90 dias) | até N linhas | DELETE por PK |
| Enviar/reconciliar reembolsos (`requested`, `processing`) | até N reembolsos | `idempotency_key` no gateway + consulta de status |
| Marcar agendamentos fora da jornada após nova revisão | 1 recurso por vez | idempotente (recalcula `needs_review`) |

Os valores de N são definidos por medição de CPU (spike 11).

## 9. Timezone

- Jornadas em hora local da unidade; conversão para UTC por data.
- Testes cobrem tenant fora de America/Sao_Paulo, datas de transição de horário de verão e profissional em unidades com timezones diferentes.

## 10. Testes obrigatórios (F4)

- Concorrência: N reservas simultâneas (`Promise.all`) do mesmo slot e recurso → exatamente 1 sucesso.
- **Profissional multiunidade:** reservas simultâneas do mesmo profissional em unidades diferentes no mesmo horário → exatamente 1 sucesso; reserva fora da jornada daquela unidade → recusada.
- Sobreposição parcial (10:00–11:00 vs 10:30–11:30) → conflito.
- Buffers geram o conflito correto.
- Combo: sala livre + profissional ocupado → falha sem ocupar a sala.
- "Qualquer profissional" escolhe outro candidato quando o primeiro conflita.
- Ciclo de vida: todas as transições da tabela §4.3; confirmar sem aprovação ou pagamento → erro.
- Hold vencido não bloqueia nova reserva, mesmo sem o cron ter rodado.
- Pagamento tardio: slot livre → recupera; slot tomado → reembolso solicitado; webhook duplicado → efeito único.
- Reembolso: duas solicitações com a mesma chave → um único registro; reembolsos que somam mais que o pago → rollback pelo CHECK; timeout do gateway → permanece `processing` até reconciliar; `payment_status` só vira `refunded` após `succeeded`.
- Recorrência: `weekly` com intervalo 2 ≠ `daily_interval` de 15; dia 31; divisão de série; exceções preservadas; duplicata impossível; disponibilidade parcial reportada.

**Limitação:** os testes rodam no miniflare (`@cloudflare/vitest-pool-workers`), que prova a invariante da PK mas não reproduz o D1 de produção. Teste de carga contra o D1 remoto de staging na F4, **só na conta de dev/staging** (ADR-020), nunca na de produção, porque a cota diária é por conta.

## 11. Plano B (não adotado)

`INSERT … SELECT … WHERE NOT EXISTS (sobreposição)` dentro do batch, confiando na serialização de escrita do D1. Menos escritas, mas a garantia depende do comportamento do runtime, não de restrição declarativa. Reavaliar se o orçamento de escrita se tornar o gargalo (ver [CLOUDFLARE_LIMITS.md](CLOUDFLARE_LIMITS.md)).
