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
  onEnable: async (ctx) => { /* seed de permissões/templates */ },
});
```

- Backend: `worker/modules/<id>/manifest.ts`.
- Frontend: `src/modules/<id>/index.ts` declara rotas lazy e itens de menu com o mesmo `id`.
- `worker/modules/registry.ts` lista todos os manifestos; no deploy/seed sincroniza `control.modules`.

## 3. Core kernel (não desligável)

| id | Conteúdo |
|---|---|
| `core.units` | Unidades |
| `core.services` | Serviços |
| `core.resources` | Profissionais (recurso tipo `professional`) |
| `core.customers` | Clientes |
| `core.scheduling` | Agenda, disponibilidade, página pública |
| `core.access` | Usuários, perfis, permissões |
| `core.settings` | Configurações, identidade visual |

Motivo: agendamento sem serviço, profissional ou unidade não existe. Permitir desligar geraria estados inválidos (ADR-004).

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

Nota: a especificação original previa "Financeiro depende de Pagamentos". Invertido: pagamento presencial/caixa existe sem gateway; o gateway é que depende do financeiro (ADR-004).

## 5. Enforcement

| Camada | Mecanismo |
|---|---|
| Rotas backend | Router do módulo montado sob `requireModule(id)` → 404 `MODULE_DISABLED` |
| Regras cruzadas | `ctx.modules.has('payments')` (ex.: exigir sinal só se `payments` ativo) |
| Cron/outbox | Handlers checam módulo do tenant antes de processar |
| Frontend | `/api/t/bootstrap` retorna módulos + permissões; menu e rotas montados dinamicamente; rota de módulo inativo → tela "recurso não disponível no seu plano" |

O frontend é conveniência, nunca barreira.

## 6. Habilitação

- **Efetivo** = módulos do plano ∪ addons do tenant ∪ overrides do admin − desabilitados por override.
- Habilitar exige dependências ativas (ou habilita junto, com confirmação).
- Desabilitar é bloqueado se houver dependentes ativos.
- Desabilitar **preserva dados**; reabilitar restaura acesso.
- Toda mudança gera `platform_audit_logs` e invalida o cache do tenant.
- Grafo validado como DAG no boot do registry (teste unitário falha em ciclo).

## 7. Versionamento

`version` documenta o contrato do módulo. Migrations são globais (uma base compartilhada), não por módulo; tabelas de módulos opcionais existem mesmo quando o módulo está desligado.

## 8. Testes

- Rota de módulo desligado → 404 `MODULE_DISABLED`.
- Habilitar sem dependência → erro; desabilitar com dependente → erro.
- Bootstrap reflete exatamente os módulos efetivos.
- Registry sem ciclos e sem `id` duplicado.
