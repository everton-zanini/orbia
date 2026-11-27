# Motor de agendamento

## 1. Princípios

1. **A invariante "sem sobreposição" vive no banco**, não na aplicação nem no frontend.
2. Consulta de disponibilidade é sugestão; a gravação transacional é a verdade.
3. Profissional é um recurso (`type = professional`). Salas, cadeiras e equipamentos usam o mesmo mecanismo.
4. Lógica de cálculo é pura (`packages/domain`), testável sem banco.

## 2. Ocupação por slots discretos

- Cada tenant tem `slot_granularity_min` (padrão **15**; opções 5/10/15). Fixo após o primeiro agendamento.
- Um agendamento ocupa, para **cada recurso** envolvido, os slots que cobrem `[starts_at − buffer_before, ends_at + buffer_after)`, arredondados para fora da grade.
- Tabela `resource_occupancy` com **PK `(resource_id, slot_start)`**: dois agendamentos não conseguem ocupar o mesmo slot do mesmo recurso.

Exemplo (granularidade 15, corte 40 min + buffer 5, barbeiro B + cadeira C, 10:00):
ocupa 10:00, 10:15, 10:30 para B e para C → 6 linhas.

## 3. Reserva (um `db.batch()` transacional)

O D1 executa `batch()` como transação: falha em qualquer statement faz rollback de tudo (doc oficial).

```
1. DELETE resource_occupancy dos slots alvo cujo appointment é hold expirado
2. INSERT appointments (status conforme booking_mode)
3. INSERT appointment_resources
4. INSERT resource_occupancy  × (slots × recursos)   ← conflito = PK violada = rollback
5. INSERT outbox (eventos de notificação)
6. INSERT audit_logs (se aplicável)
```

Violação de PK em (4) → resposta `409 SLOT_TAKEN` com sugestão de próximos horários.

**"Qualquer profissional":** servidor ordena candidatos elegíveis (menor carga no dia), tenta o batch; em `SLOT_TAKEN`, tenta o próximo. Máximo 3 tentativas.

**Combos (dentista + sala):** cada requisito de `service_requirements` resolve um recurso; todos entram no mesmo batch — ou reserva tudo, ou nada.

## 4. Transições

| Ação | Efeito na ocupação |
|---|---|
| Criar (auto) | `confirmed`, ocupa |
| Criar (aprovação manual) | `pending`, **ocupa** (evita overbooking enquanto aguarda) |
| Aprovar | `pending → confirmed` |
| Recusar / cancelar | status `cancelled` + DELETE ocupação no mesmo batch |
| Reagendar | um batch: DELETE ocupação antiga + INSERT nova + UPDATE appointment |
| Concluir / não compareceu | status atualizado; ocupação pode ser removida (histórico fica em `appointments`) |
| Hold de pagamento expirado | cron libera; reserva também libera slots expirados no passo 1 |

Edições concorrentes do mesmo agendamento: coluna `version` (concorrência otimista).

## 5. Disponibilidade (leitura)

```
janela do dia (hora local + tz)
  ∩ business_hours (unidade ∩ recurso)
  − availability_exceptions (block/holiday), + extra
  − resource_occupancy existente
  − antecedência mínima / horizonte máximo
  → slots livres onde existem recursos para TODOS os requisitos do serviço
```

Leituras podem estar defasadas (cache, réplicas de leitura). A PK protege a gravação.

## 6. Recorrência (módulo `recurrence`)

- Regras: semanal (`every N weeks` em dias da semana) e mensal (dia do mês, ex.: todo dia 10). Intervalo "a cada 15 dias" = semanal com N=2.
- **Ocorrências materializadas** (necessário para ocupação). Horizonte máximo de 6 meses ou 26 ocorrências; séries sem fim são estendidas pelo cron.
- Fluxo:
  1. **Preview:** servidor calcula cada data e marca disponível/indisponível (com motivo).
  2. Usuário confirma.
  3. Cada ocorrência disponível é gravada em seu próprio batch.
  4. Resposta lista criadas e conflitos (inclusive conflitos de corrida entre preview e gravação).
- **Disponibilidade parcial:** a série é criada com as ocorrências disponíveis; as indisponíveis ficam registradas como conflito e não geram agendamento. O usuário pode escolher horário alternativo para cada uma.
- `UNIQUE(series_id, occurrence_date)` impede duplicata.
- Editar/cancelar: **esta ocorrência**, **esta e futuras** (encerra a série e cria nova a partir da data), **toda a série** (só ocorrências futuras não concluídas).
- Dia 31 em meses curtos: ocorrência vai para o último dia do mês (documentado na UI).

## 7. Timezone

- Regras de horário em hora local da unidade; conversão para UTC por data (considera mudanças de offset).
- Testes cobrem tenant fora de America/Sao_Paulo e datas de transição de horário de verão.

## 8. Testes obrigatórios (F4)

- Concorrência: N reservas simultâneas (`Promise.all`) do mesmo slot/recurso → exatamente 1 sucesso.
- Sobreposição parcial (10:00–11:00 vs 10:30–11:30) → conflito.
- Buffers geram conflito correto.
- Combo: sala livre + profissional ocupado → falha sem ocupar a sala.
- "Qualquer profissional" escolhe outro candidato quando o primeiro conflita.
- Cancelamento libera o slot; reagendamento é atômico.
- Hold expirado não bloqueia nova reserva.
- Recorrência: duplicata impossível; disponibilidade parcial reportada.

**Limitação:** testes rodam no miniflare (`@cloudflare/vitest-pool-workers`), que prova a invariante da PK, mas não reproduz o D1 de produção. Teste de carga contra D1 remoto de staging na F4 — **só na conta de dev/staging** (ADR-020), nunca na conta de produção, porque a cota diária é por conta.

## 9. Plano B (não adotado)

`INSERT … SELECT … WHERE NOT EXISTS (sobreposição)` dentro do batch, confiando na serialização de escrita do D1. Menos escritas, mas a garantia depende do comportamento do runtime, não de restrição declarativa. Reavaliar se o orçamento de escrita do Free se tornar o gargalo (ver [CLOUDFLARE_LIMITS.md](CLOUDFLARE_LIMITS.md)).
