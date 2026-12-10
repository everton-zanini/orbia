# Session log

Entradas mais recentes no topo.

## 2026-12-10 — Etapa 5: login (deploy pendente)

**Feito:**
- `migrations/0004_auth.sql`: `users` (admin da plataforma ou equipe de uma empresa; e-mail único por empresa) e `sessions` (guarda só o SHA-256 do token).
- `worker/auth.ts`: senha PBKDF2-SHA256 100k (limite do Workers; nº de iterações gravado no hash); cookie HttpOnly + Secure + SameSite=Strict, 30 dias; login sem revelar se o e-mail existe; `requireAuth('platform'|'tenant')`.
- 1º admin via `POST /api/auth/setup` com segredo `SETUP_TOKEN`; só funciona enquanto não há admin (INSERT condicional atômico).
- Rotas protegidas: `/api/admin/*` (admin), `/api/t/:slug/clientes|agenda/*` (equipe da empresa ou admin). Públicas: info da empresa, manifests, `/agendar/*`.
- Admin cria/remove acessos da equipe e troca senha (derruba sessões).
- Rate limit (binding da Cloudflare): login 10/min por IP+e-mail; agendamento público 10/min por IP+empresa.
- Telas: login no `/admin` e no `/:slug/painel`, "Sair", aviso quando a conta logada não tem acesso; sessão expirada recarrega para o login.
- 32 testes passando (8 novos: PBKDF2 no workerd, setup, 401 sem login, rotas públicas abertas, isolamento entre equipes, logout/troca de senha, empresa inativa, rate limit). Typecheck e build ok. Validado no navegador (login admin, criar acesso, login equipe, equipe barrada no admin).

**Deploy (feito em 2026-12-10):**
- Produção: https://orbia.everton-zanini.workers.dev (conta Cloudflare pessoal do usuário, subdomínio `everton-zanini.workers.dev`).
- D1 remoto `orbia` (`f8ba00bf-…`, região ENAM) com migrations 0001–0004.
- Conferido em produção: `/`, `/admin`, `/sw.js`, ícones 200; `/api/admin/tenants` sem login 401; login com e-mail inexistente 401; setup sem token 403.
- Na rede corporativa o `curl`/PowerShell falham na checagem de revogação do certificado (schannel); com `--ssl-no-revoke` funciona.

**Pendente:**
- ~~SETUP_TOKEN e 1º admin~~: feitos pelo usuário em 2026-12-10.
- Testar instalação do PWA num celular.
- Recuperação de senha por e-mail (hoje o admin troca).
- Mais de um admin da plataforma: só via SQL por enquanto.
- Agendamento público: ainda sem verificação do telefone (Turnstile/SMS se houver abuso).
- Sessões expiradas não são apagadas (só ignoradas); limpar com cron se a tabela crescer.
- Build de produção (`vite preview`) conferido: login com e-mail inexistente → 401, admin sem login → 401.
- Nada commitado.

## 2026-12-10 — Etapa 4: PWA

**Feito:**
- Manifest por empresa servido pelo Worker: cliente `/api/t/:slug/manifest.webmanifest` (escopo `/:slug/`) e equipe `/api/t/:slug/painel.webmanifest` (escopo `/:slug/painel/`) → dois apps instaláveis separados. Empresa inativa: 403.
- Ícones em `public/` (SVG + PNG 192/512/maskable/apple-touch), gerados com ImageMagick no container.
- `public/sw.js` escrito à mão: páginas rede-primeiro com fallback offline do shell; assets com hash cache-first; **`/api` nunca vai para cache**. Registrado só em produção.
- Botão "Instalar app" quando o navegador oferece (`beforeinstallprompt`); erro de rede vira "Sem conexão".
- 24 testes passando (1 novo: manifest/escopos/inativa). Typecheck e build ok.
- Validado no build de produção (`npm run preview`): SW ativo controlando a página, manifest correto para cliente e painel, ícones 200, cache sem `/api`.

**Não verificado:**
- O prompt de instalação real (o navegador do app e o Chrome automatizado não disparam `beforeinstallprompt`). Testar num celular/Chrome comum após o deploy (exige HTTPS).
- Modo offline não testado na prática.
- iOS: sem prompt; instalação via "Adicionar à Tela de Início".

**Próximo:** Etapa 5 (auth + deploy), aguardando aprovação.

## 2026-12-10 — Etapa 3: agendamento

**Feito:**
- `migrations/0003_scheduling.sql`: profissionais, serviços (duração/preço), expediente semanal (vários intervalos/dia), agendamentos (UTC, status booked/cancelled, origem panel/online).
- `worker/time.ts`: hora local da empresa ↔ UTC só com Intl (cobre horário de verão).
- `worker/scheduling.ts`:
  - Painel `/api/t/:slug/agenda`: profissionais + expediente, serviços, disponibilidade, agenda do dia, criar (pode encaixar fora do expediente) e cancelar.
  - Público `/api/t/:slug/agendar`: catálogo, disponibilidade, reservar com nome+telefone (cria/reaproveita cliente pelo telefone; não sobrescreve nome). Exige futuro e dentro do expediente.
  - Sem reserva duplicada: checagem de sobreposição e INSERT no mesmo statement (atômico no D1). Testado com 5 reservas simultâneas: só 1 passa.
- Excluir cliente com agendamento → 409. Profissional/serviço não se excluem: desativar.
- Telas: painel com abas Agenda / Clientes / Equipe e serviços; página do cliente `/:slug` (serviço → profissional ou "qualquer" → dia (14 dias) → horário → nome+telefone).
- 23 testes passando (10 novos). Typecheck ok. Fluxo completo validado no navegador (cadastro de equipe/serviço no painel, reserva no celular, aparece na agenda, novo agendamento pelo painel e erro de conflito na tela).

**Pendente / riscos:**
- Página pública sem rate limit nem verificação do telefone: alguém pode lotar a agenda. Avaliar Turnstile na etapa 5.
- Cliente final não cancela/remarca sozinho (precisa de login ou link; fora do MVP).
- Grade de horários fixa em 15 min; tela edita 1 pausa por dia.
- **Etapa 5, atenção:** o slug fica público pelo link de agendamento, então hoje qualquer um lê clientes (nome/telefone) e a agenda. Separar na auth:
  - só equipe: `/api/admin`, `/api/t/:slug/clientes/*`, `/api/t/:slug/agenda/*`;
  - público: `GET /api/t/:slug` e `/api/t/:slug/agendar/*`.
- Nada commitado.

**Próximo:** Etapa 4 (PWA), aguardando aprovação.

## 2026-12-10 — Etapa 2: cadastro de clientes

**Feito:**
- `migrations/0002_customers.sql`: telefone único por empresa (`UNIQUE(tenant_id, phone)`), cascata ao remover a empresa.
- API `/api/t/:slug/clientes` (`worker/customers.ts`): listar/buscar (nome ou telefone), ver, criar, editar, excluir. Bloqueada sem o módulo `clientes`. Toda query filtra por `tenant_id`.
- Telefone salvo só com dígitos (10–13); exibido formatado.
- Tela de clientes no painel (`src/customers.tsx`).
- 13 testes passando (5 novos: CRUD, validação, telefone único por empresa, isolamento A×B por id, bloqueio sem módulo e com empresa inativa). Typecheck ok. Validado no navegador via Docker.

**Pendente / riscos:**
- Listagem limitada a 200, sem paginação.
- Excluir cliente com agendamentos: tratar na etapa 3.
- Ao criar arquivo novo, o Vite do container às vezes não enxerga: `docker compose restart`.
- Nada commitado.

**Próximo:** Etapa 3 (agendamento), aguardando aprovação.

## 2026-12-10 — Recomeço do zero + Etapa 1

**Contexto:** pasta do repo estava vazia (tudo do commit `00c84cd` apagado no working tree; etapa 4 antiga não commitada perdida). Decidido recomeçar enxuto. Código antigo recuperável via `git show 00c84cd:<arquivo>`.

**Decisões:**
- Multiempresa por slug; domínio próprio depois.
- Módulos `clientes` e `agendamento` (agendamento requer clientes).
- Agenda por profissional; cliente final agenda com nome + telefone, sem login.
- PWA para empresa e cliente.

**Etapas:** 1 base+admin+módulos · 2 clientes · 3 agendamento · 4 PWA · 5 auth+deploy. Cada uma com aprovação explícita.

**Feito na etapa 1:**
- Worker Hono + React SPA + D1 (`migrations/0001_tenants.sql`).
- Admin: criar, inativar/ativar, remover (confirmação por slug), ligar/desligar módulos com checagem de dependência.
- `tenantMiddleware` (slug → empresa, inativa = 403) e `requireModule()`.
- Telas `/admin`, `/:slug`, `/:slug/painel` (placeholders das etapas 2–3).
- 8 testes passando (slug inválido/reservado/duplicado, fuso, inativa, cascata, dependência, bloqueio de módulo entre empresas). Typecheck e build ok. Fluxo validado no navegador.
- Docker compose opcional (testado: sobe, migra D1 e responde a API; só em 127.0.0.1). Dev local também só em localhost.

**Pendente / riscos:**
- `/api/admin` sem auth: nada remoto antes da etapa 5.
- `database_id` do D1 é fictício até criar o banco real.
- Nada commitado.

**Próximo:** Etapa 2 (cadastro de clientes), aguardando aprovação.
