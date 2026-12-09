# Sistema de módulos

## 1. Conceito

Um módulo é **código** (rotas, regras, telas) declarado num manifesto. O painel central não cria módulos em runtime: ele gerencia o **catálogo comercial** (descrição, disponibilidade, planos, preço de addon) e a **habilitação por tenant**.

Novos módulos = novo diretório + registro no registry + deploy. A arquitetura não muda.

## 2. Manifesto

```ts
export default defineModule({
  id: 'payments',
  name: 'Pagamentos online',
  version: '1.0.0',
  core: false,
  dependsOn: ['finance'],
  permissions: ['payments.view', 'payments.charge', 'payments.refund'],
  settingsSchema: z.object({ provider: z.enum(['asaas', 'mercadopago']).optional() }),
  api: (app) => app.route('/payments', routes),
  nav: [{ path: '/painel/pagamentos', label: 'Pagamentos', icon: 'credit-card', permission: 'payments.view' }],
  provision: async (tx, ctx) => { /* upserts idempotentes na base tenant */ },
});
```

- Backend: `worker/modules/<id>/manifest.ts`.
- Frontend: `src/modules/<id>/index.ts` declara rotas lazy e itens de menu com o mesmo `id`.
- `worker/modules/registry.ts` lista todos os manifestos; no deploy/seed sincroniza `control.modules`.
- `provision` só pode usar operações idempotentes (`INSERT … ON CONFLICT DO NOTHING/UPDATE`) e é executado num único `db.batch()` na base tenant.

## 3. Core kernel (não desligável)

| id | Conteúdo |
|---|---|
| `core.units` | Unidades |
| `core.services` | Serviços |
| `core.resources` | Profissionais (recurso `professional`, multiunidade) |
| `core.customers` | Clientes |
| `core.scheduling` | Agenda, disponibilidade, página pública |
| `core.access` | Usuários, perfis, permissões |
| `core.settings` | Configurações, identidade visual |

Motivo: agendamento sem serviço, profissional ou unidade não existe (ADR-004). O core só fica indisponível quando o **tenant** está suspenso.

## 4. Módulos opcionais

| id | Depende de | Fase |
|---|---|---|
| `resources-advanced` (salas, cadeiras, equipamentos, combos) | core | F4 |
| `recurrence` | core | F4 |
| `notifications` (canais e-mail/WhatsApp/push, lembretes) | core | F5 |
| `finance` (caixa, pagamentos presenciais) | core | F6 |
| `payments` (cobrança online, sinal, Pix/cartão) | `finance` | F6 |
| `reports` | core | F6 |
| `inventory` | `finance` | F7 |
| `loyalty` | core | F7 |
| `marketing` | `notifications` | F7 |
| `reviews` | core | F7 |

A especificação original previa "Financeiro depende de Pagamentos". Invertido: caixa e pagamento presencial existem sem gateway; o gateway é que depende do financeiro (ADR-004).

## 5. Precedência (ADR-026)

Cálculo do estado **efetivo** de um módulo para um tenant. A primeira regra que se aplica decide:

| Ordem | Regra | Resultado | Motivo exibido |
|---|---|---|---|
| 1 | Tenant `suspended` ou `cancelled` | **desligado** (inclusive o core) | `tenant_suspended` |
| 2 | Módulo core | ligado | `core` |
| 3 | `modules.platform_status = disabled` (kill switch global) | desligado | `platform_disabled` |
| 4 | Override `force_off` vigente (`expires_at` nulo ou futuro) | desligado | `admin_suspended` + `reason` |
| 5 | Override `force_on` vigente | ligado | `admin_granted` |
| 6 | Addon do tenant ativo e vigente | ligado | `addon` |
| 7 | Incluído no plano da assinatura | ligado | `plan` |
| 8 | Nenhuma das anteriores | desligado | `not_contracted` |

Kill switch global e `force_off` **não se aplicam a módulos core**: a API do admin recusa criá-los (validação + teste). Para cortar o core, só suspendendo o tenant.

Depois do cálculo individual:

- **Dependências:** módulo ligado cuja dependência ficou desligada → **desligado** com motivo `dependency_unavailable:<id>`. Nunca liga a dependência automaticamente.
- **Provisionamento:** módulo ligado cujo `tenant_modules.state ≠ enabled` (ou `provisioned_version` antiga) → **indisponível** com motivo `provisioning`, até o reconciliador concluir (§7).
- **Suspensão forçada** (`force_off`) é a ferramenta do admin para cortar funcionalidade específica (inadimplência parcial, abuso, incidente) sem suspender o tenant. Exige `reason` e gera `platform_audit_logs`.
- **Plano de menor valor (downgrade):** módulos que saem do plano passam a `not_contracted` no início do novo período; dados preservados.
- **`past_due`:** não desliga módulos automaticamente; a régua de inadimplência (F6) decide quando aplicar `force_off` ou suspender o tenant.

O cálculo é uma função pura em `packages/domain` (`resolveEffectiveModules`), com testes para cada linha da tabela.

**Sincronização com o provisionamento:** o estado efetivo (precedência) e o `desired_state` do provisionamento (§7) não podem divergir.

- Toda escrita que muda plano, assinatura, addon, override ou kill switch recalcula o efetivo dos módulos afetados e grava `tenant_modules.desired_state` (e `state = enabling/disabling` quando muda) **no mesmo batch da base control**.
- Overrides e addons com `expires_at` são varridos por um job em lotes (`expires_at <= now` e ainda não processados), que aplica a mesma regra.
- Kill switch global atinge muitos tenants: o job o propaga em lotes, com progresso em `job_state`. Enquanto isso, o cálculo efetivo já trata o módulo como desligado (linha 3), então o corte é imediato.

## 6. Enforcement

| Camada | Mecanismo |
|---|---|
| Rotas backend | Router do módulo montado sob `requireModule(id)` → 404 `MODULE_DISABLED` com o motivo |
| Regras cruzadas | `ctx.modules.has('payments')` (ex.: exigir sinal só se `payments` estiver efetivo) |
| Jobs do cron | Handlers checam o módulo efetivo do tenant antes de processar cada item |
| Frontend | `/api/t/bootstrap` retorna módulos efetivos + motivos + permissões; menu e rotas montados dinamicamente; módulo indisponível → tela explicando o motivo |

O frontend é conveniência, nunca barreira. O estado efetivo segue o cache de tenant (até 60 s); `force_off` e suspensão bloqueiam **escritas** imediatamente porque o caminho de escrita relê o estado.

## 7. Ativação idempotente entre bases (ADR-025)

Sem transação distribuída: `DB_CONTROL` guarda o **estado desejado e o progresso**; `DB_TENANT` guarda um **marcador idempotente** gravado no mesmo batch do provisionamento.

### 7.1 Estados (`control.tenant_modules`)

```
            enable                   provision ok
disabled ──────────► enabling ─────────────────────► enabled
   ▲                    │ falha                          │ disable
   │                    ▼                                ▼
   │              enable_failed ──(retry)──► enabling  disabling ──► disabled
   │                    │ tentativas esgotadas
   └────────────────────┴──► requer ação do admin (alerta)
```

| Campo | Uso |
|---|---|
| `desired_state` | `enabled` / `disabled` — intenção registrada pelo admin ou pelo plano |
| `state` | `disabled`, `enabling`, `enabled`, `enable_failed`, `disabling` |
| `operation_id` | UUID da tentativa atual; repassado ao provisionamento |
| `attempts`, `next_retry_at`, `last_error` | Retry com backoff exponencial (máx. 8 tentativas) |
| `provisioned_version` | Versão do manifesto já provisionada |

### 7.2 Fluxo de ativação

1. **Control (1 batch):** `desired_state = enabled`, `state = enabling`, novo `operation_id`, `platform_audit_logs`.
2. **Tenant (1 batch):** se já existe `module_provisioning(module_id, version)` concluído, pula; senão executa `provision()` + grava `module_provisioning(module_id, version, operation_id, completed_at)` **no mesmo batch**. Rollback total em caso de falha.
3. **Control (1 batch):** `state = enabled`, `provisioned_version = version`, `attempts = 0`.

Falhas:

| Ponto da falha | Estado resultante | Recuperação |
|---|---|---|
| Entre 1 e 2 (Worker morreu) | `enabling` sem marcador | Reconciliador reexecuta o passo 2 |
| No passo 2 | `enable_failed` + `last_error` | Retry com backoff; passo 2 é idempotente |
| Entre 2 e 3 | `enabling` com marcador | Reconciliador vê o marcador e só executa o passo 3 |
| Tentativas esgotadas | `enable_failed` | Alerta no admin; botão "reprocessar" zera tentativas |

O reconciliador é um job do agendador limitado (ADR-027): seleciona `state IN (enabling, disabling, enable_failed)` com `next_retry_at <= now`, em lotes pequenos.

### 7.3 Desativação

1. Control: `desired_state = disabled`, `state = disabling`.
2. Tenant: hook `deprovision` opcional e idempotente (a maioria dos módulos não faz nada; **dados são preservados**).
3. Control: `state = disabled`.

O módulo deixa de ser efetivo assim que `desired_state = disabled` (não espera o passo 3).

### 7.4 Atualização de versão

Deploy com `manifest.version > provisioned_version` → reconciliador executa `provision()` da nova versão para os tenants afetados, em lotes. Enquanto isso o módulo continua efetivo na versão anterior (provisionamentos devem ser compatíveis para frente).

### 7.5 Provisionamento de tenant

Mesmo padrão: `tenants.provisioning_state` (`pending → provisioning → ready | failed`), marcador `module_provisioning` dos módulos core na base tenant, reconciliador e reprocessamento manual.

## 8. Habilitação — regras de validação

- Habilitar exige dependências efetivas (ou a UI oferece habilitar junto).
- Desabilitar é bloqueado se houver dependentes efetivos.
- Grafo validado como DAG no boot do registry (teste unitário falha em ciclo).
- Toda mudança gera `platform_audit_logs`.

## 9. Versionamento

`version` documenta o contrato do módulo e dispara reprovisionamento. Migrations de schema são globais (uma base compartilhada): as tabelas de módulos opcionais existem mesmo com o módulo desligado.

## 10. Testes

- Cada linha da tabela de precedência (§5), incluindo dependência e expiração de override.
- `force_off` e kill switch em módulo core → recusados.
- Upgrade de plano, `force_on` e expiração de addon/override → `desired_state` atualizado e reconciliador converge.
- Rota de módulo desligado → 404 `MODULE_DISABLED` com motivo.
- Ativação: falha simulada em cada ponto da tabela §7.2 → reconciliador converge para `enabled` sem duplicar dados.
- Provisionamento executado duas vezes → mesmo resultado.
- Registry sem ciclos e sem `id` duplicado.
