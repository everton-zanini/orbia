# Autenticação

**Status:** hipótese de arquitetura (ADR-012 e ADR-029). Nada aqui está validado até os spikes 1 e 13 serem concluídos. A recomendação "passkeys + código por e-mail" continua **hipótese** até a estratégia de múltiplos domínios ser comprovada em navegadores reais.

> **Spike 13 exige domínio real.** Sem um domínio de teste na conta dev, o spike 13 é **parcial e inconclusivo** (`workers.dev` está na Public Suffix List e `*.localhost` é caso especial dos navegadores). Nessa situação, **ADR-012 e ADR-029 permanecem pendentes** e a **autenticação definitiva da F2 não pode começar**.

Escopo: autenticação da **equipe** dos estabelecimentos e dos **administradores da plataforma**. Clientes finais não fazem login no MVP (usam link seguro com token por agendamento).

## 1. Requisitos

- Sem senha armazenada no Free enquanto não houver hashing com parâmetros OWASP viável (ADR-012). **Parâmetros criptográficos não são reduzidos** para caber no limite de CPU.
- Funcionar com tenants em subdomínio da plataforma **e** com domínios próprios.
- Resistência a enumeração de usuários, abuso de envio de código e força bruta.
- Recuperação de conta e perda de passkeys sem intervenção manual no caso comum.
- Isolamento: credencial de um tenant nunca autentica em outro.

## 2. O problema de RP ID com múltiplos domínios

Fatos do WebAuthn relevantes:

- Toda passkey é vinculada a um **RP ID**, que precisa ser o host da página ou um sufixo registrável dele. Uma passkey criada para `orbia.com.br` funciona em `barbearia.orbia.com.br` e em `studio.orbia.com.br`, mas **nunca** em `agendamento.cliente.com.br`.
- Um domínio próprio independente não pode usar o RP ID da plataforma. A extensão *Related Origin Requests* (`/.well-known/webauthn`) permite listar origens relacionadas, mas tem limite pequeno de domínios distintos e suporte desigual entre navegadores **[HIPÓTESE — confirmar no spike 13]**; não serve para centenas de domínios de clientes.
- `workers.dev` está na Public Suffix List: o RP ID precisa ser o host completo do Worker.

## 3. Estratégia: host canônico da equipe (ADR-029)

**A equipe sempre se autentica e usa o painel no subdomínio da plataforma**, nunca no domínio próprio do cliente.

| Superfície | Host | Login? |
|---|---|---|
| PWA pública `/agendar/` | `<slug>.<root>` **ou** domínio próprio | Não (cliente final usa link seguro) |
| PWA da equipe `/painel/` | **somente** `<slug>.<root>` | Sim |
| Control plane `/admin/` | `ADMIN_HOST` | Sim (credenciais separadas) |

- Acesso a `/painel/` num domínio próprio → redirecionamento 302 para `https://<slug>.<root>/painel/` (o próprio Worker resolve o slug pelo `tenant_domains`).
- Domínio próprio é uma camada de marca da página pública, não um segundo ambiente de autenticação.

### 3.1 RP ID por superfície

| Superfície | RP ID | Motivo |
|---|---|---|
| Equipe dos tenants | `WEBAUTHN_RP_ID_TENANT` = `<root>` (ex.: `orbia.com.br`) | Passkey sobrevive à troca de slug; uma única origem confiável por ambiente |
| Admin da plataforma | `WEBAUTHN_RP_ID_ADMIN` = `ADMIN_HOST` (ex.: `admin.orbia.com.br`) | Credenciais de admin não aparecem nem funcionam em hosts de tenant |
| DEVELOPMENT | host completo do workers.dev | Public Suffix List |
| LOCAL | `localhost` **[HIPÓTESE — spike 13: aceitação de RP ID `localhost` em `*.localhost`]** | Fallback: RP ID = host completo |
| test | conforme a biblioteca de teste (WebAuthn virtual do Playwright/CDP) | |

Consequências de RP ID = `<root>` para os tenants:

- O seletor de contas do navegador pode listar passkeys da mesma pessoa em tenants diferentes. Isso só é visível no dispositivo do próprio usuário; não revela nada a terceiros.
- O servidor **sempre** verifica que a credencial pertence a um usuário do tenant resolvido pelo host (`webauthn_credentials.tenant_id = ctx.tenantId`); credencial de outro tenant → falha genérica.
- **Origin exato:** `clientDataJSON.origin` precisa ser **igual** à origem canônica do tenant resolvido (`https://<slug>.<root>`), não qualquer `*.<root>`. Com RP ID compartilhado, essa checagem e a anterior são o que isola os tenants.
- `allowCredentials` não é enviado antes da identificação (usa *discoverable credentials*), para não revelar quais contas existem.

**Alternativa considerada:** RP ID = host do tenant (`barbearia.orbia.com.br`). Isola melhor as passkeys por tenant, mas troca de slug invalida todas as passkeys da equipe. Fica registrada como opção caso o spike 13 revele problema com o RP ID de domínio-pai.

## 4. Fluxos

### 4.1 Cadastro inicial (convite)

1. Admin da plataforma cria o tenant e o e-mail do proprietário; ou o proprietário/gerente convida um membro da equipe.
2. `invitations`: token aleatório de 32 bytes (armazenado como SHA-256), validade de 72 h, uso único, vinculado a tenant + e-mail + papel.
3. O e-mail leva ao host canônico: `https://<slug>.<root>/painel/convite/<token>`.
4. Ao abrir: o token é validado e consumido; cria-se o usuário (o e-mail fica verificado por ter recebido o link).
5. Cadastro de passkey: fortemente incentivado, com recomendação de duas (ex.: celular + computador). Se o dispositivo não suportar, a pessoa segue com o código por e-mail.

### 4.2 Login

| Passo | Passkey (principal) | Código por e-mail (alternativo) |
|---|---|---|
| 1 | `POST /api/t/auth/webauthn/options` → desafio sem estado (aleatório de 32 bytes + expiração de 5 min + HMAC), não gravado no banco; uso único garantido ao consumir; sem `allowCredentials` | `POST /api/t/auth/code` com e-mail + Turnstile |
| 2 | Navegador assina; `userVerification: "required"` | Resposta **sempre** `202` com a mesma mensagem, exista o e-mail ou não |
| 3 | Servidor verifica origin, RP ID, desafio, assinatura, flags UV/UP e contador; credencial ∈ tenant | Se o usuário existir e estiver dentro dos limites: desafio criado e e-mail enviado via `ctx.waitUntil` (fora do tempo de resposta) |
| 4 | Sessão criada | Usuário digita o código de 6 dígitos no **mesmo navegador** (cookie `auth_challenge` com o ID do desafio) |
| 5 | | Código correto → sessão criada |

- `attestation: "none"`; algoritmos ES256 e Ed25519 (RS256 aceito se o autenticador exigir).
- Código: 6 dígitos de CSPRNG, guardado como `HMAC-SHA256(pepper, challenge_id ‖ código)`, expira em 10 min, uso único.
- O envio do código via `waitUntil` é uma **exceção deliberada ao ADR-009** (outbox): latência de login não pode esperar o cron. Se o envio falhar, o usuário pede um novo código; a falha é registrada em `notification_failures`.
- O código por e-mail tem a força da conta de e-mail do usuário. Isso é explícito e aceito; a mitigação está no §5 e na política de perfis (§4.5).

### 4.3 Recuperação e perda de passkeys

| Situação | Fluxo |
|---|---|
| Perdeu um dispositivo, tem outra passkey | Entra com a outra e revoga a perdida em "Segurança" |
| Perdeu todas as passkeys, tem o e-mail | Login por código → **sessão de recuperação** (restrita: só permite cadastrar nova passkey e revogar as antigas) → sessão normal |
| Perdeu o acesso ao e-mail | Proprietário ou gerente com permissão `access.users.manage` altera o e-mail ou reemite o convite (auditado) |
| O proprietário perdeu tudo | Procedimento de suporte da plataforma com verificação de identidade fora do sistema, executado no admin e auditado em `platform_audit_logs` |

Proteções pós-recuperação:

- Toda passkey nova e toda recuperação geram e-mail para o usuário **e** para os proprietários do tenant.
- **Quarentena de 24 h** para ações sensíveis após recuperação ou nova passkey vinda de sessão por código: exportar dados, mudar dados de pagamento/recebimento, alterar papéis e permissões, excluir dados.
- Revogar passkey ou recuperar conta encerra todas as outras sessões do usuário.

### 4.4 Administradores da plataforma

- RP ID e tabela próprios (`platform_users`, `platform_webauthn_credentials`).
- **Passkey obrigatória**; código por e-mail só como recuperação, com quarentena.
- Mínimo de dois administradores com passkey cadastrada antes do primeiro deploy de produção.

### 4.5 Política por perfil (configurável pelo tenant)

| Perfil | Padrão |
|---|---|
| Proprietário | Passkey fortemente recomendada; aviso persistente até ter 2 passkeys |
| Gerente, recepcionista, profissional | Passkey ou código |
| Opção do tenant "exigir passkey para perfis administrativos" | Desligada por padrão; quando ligada, código por e-mail só abre sessão de recuperação |

## 5. Proteção contra abuso

Proteção em **camadas** (detalhe e análise de custo no §5.1): borda Cloudflare → Turnstile → validação sem estado → limitador em memória/binding → controles persistentes no D1 → disjuntor global. O D1 guarda os controles que precisam persistir, mas **não é a primeira nem a única camada**, e nenhuma escrita acontece antes do Turnstile.

| Vetor | Proteção |
|---|---|
| **Enumeração de usuários** | Mesma resposta e mesmo status para e-mail existente ou não; o cookie `auth_challenge` é **sempre** definido, com ID pré-gerado, mesmo para e-mail inexistente; toda escrita que depende da existência do usuário (criar desafio, enviar e-mail) acontece depois da resposta, via `waitUntil`, então nem o cookie nem o tempo de resposta revelam a conta; login por passkey sem `allowCredentials`; mensagens de erro genéricas |
| **Abuso de envio de código** (spam, custo de e-mail) | Turnstile obrigatório no pedido de código; por e-mail+tenant: máx. 3 códigos/15 min e 10/dia; por IP (hash com salt diário): máx. 20 pedidos/15 min; por tenant: teto diário de e-mails de autenticação |
| **Força bruta do código** | Máx. 5 tentativas por desafio; 3 desafios falhos em 24 h → bloqueio de 30 min do código por e-mail para aquela conta (passkey continua funcionando); desafio preso ao navegador (cookie) |
| **Força bruta de passkey** | Não aplicável criptograficamente; limite por IP para evitar consumo de cota (desafios custam escrita) |
| **Replay** | Desafios de uso único com expiração; contador de assinatura verificado (alerta se regredir) |
| **Roubo de sessão** | Cookie `__Host-`, HttpOnly, Secure, SameSite=Lax; token opaco com hash no banco; rotação no login e na recuperação |
| **CSRF** | SameSite=Lax + verificação de `Origin` |
| **Convites** | Token de uso único, 72 h, vinculado ao e-mail; reemissão invalida o anterior |

Contadores: tabela `auth_rate_limits (key_hash, window_start, count)` com UPSERT por janela fixa. Custo: 1 a 2 escritas por tentativa (entra no orçamento do CLOUDFLARE_LIMITS §2).

### 5.1 Esgotamento de cotas por abuso

**O problema:** as cotas do Free são **por conta e diárias** (100 mil requests de Worker, 100 mil escritas e 5 milhões de leituras D1). Se o próprio mecanismo anti-abuso gravar no D1 a cada tentativa, um atacante transforma a proteção em vetor de negação de serviço: esgota a cota de escrita e derruba **todos** os estabelecimentos até 00:00 UTC. Por isso o D1 **não pode ser a única nem a primeira camada**.

**Custo de um ataque sem defesa em profundidade [HIPÓTESE]:**

| Ataque | Custo por tentativa sem as camadas abaixo | Volume para esgotar |
|---|---|---|
| Pedido de código com e-mails aleatórios | 1 request + 2 escritas (contadores por IP e por e-mail) | ~50 mil tentativas esgotam as escritas; ~100 mil esgotam os requests |
| Pedido de código para e-mail real | 1 request + 2 escritas de contador + 3 do desafio | ~20 mil tentativas |
| Opções de login por passkey, se o desafio fosse gravado | 1 request + 3 escritas | ~33 mil tentativas |
| Tentativas de código | 1 request + 1–2 escritas | ~50 mil tentativas |

Para comparação, 1 tentativa por segundo durante um dia = 86.400 requests: só isso já se aproxima do teto diário de requests do Worker, independente do D1.

**Camadas (da mais barata para a mais cara), cada uma só alcançada se a anterior aprovar:**

| Camada | Mecanismo | Consome cota do Worker? | Consome D1? | Disponibilidade |
|---|---|---|---|---|
| **L0 — Borda Cloudflare** | Regras de rate limiting do WAF nos caminhos `/api/*/auth/*`, Bot Fight Mode, bloqueio por país/ASN se necessário | **Não** (bloqueia antes do Worker) | Não | Exige zona com domínio (não funciona em workers.dev). Quantidade de regras e janelas disponíveis no plano Free **[HIPÓTESE — confirmar na doc do WAF]** |
| **L1 — Turnstile** | Token obrigatório em todo endpoint de autenticação que pode gerar escrita (pedido de código, tentativa de código, convite); validado via `siteverify` (subrequest, sem D1) **antes de qualquer acesso ao banco**; token de uso único | Sim (1 request) | **Não** | Grátis; disponível |
| **L2 — Validação sem estado** | Formato do e-mail, tamanho do body, host/tenant resolvido do cache, cookie de desafio assinado (HMAC) | Sim | Não | Sempre |
| **L3 — Limitador em memória e binding** | Contador aproximado por IP no isolate (custo zero, por localização); rate limiting binding se disponível no Free (spike 2) | Sim | Não | Memória: sempre; binding: a confirmar |
| **L4 — Controles persistentes no D1** | `auth_rate_limits` por e-mail+tenant e por tenant, bloqueio de 30 min, contagem de tentativas do desafio | Sim | **Sim — só para quem passou L0–L3** | Sempre |
| **L5 — Disjuntor global** | Teto diário de escritas de autenticação por tenant e para a plataforma; ao atingir, o pedido de código passa a exigir Turnstile interativo (modo "managed/challenge") ou é suspenso temporariamente, e o login por passkey continua funcionando | Sim | Mínimo (lido do contador da L4) | Sempre |

**Regras de projeto que reduzem escrita em fluxos não autenticados:**

- **Desafio de login por passkey sem estado:** o desafio é `aleatório ‖ expiração ‖ HMAC(segredo)`, não é gravado. A proteção contra replay grava apenas o identificador do desafio **consumido** e só depois de uma asserção válida. Opções de login → **zero escrita**.
- **Pedido de código:** nenhuma escrita antes de o Turnstile ser aprovado; para e-mail inexistente, nenhuma escrita além do contador (que também só existe após o Turnstile).
- **Contadores agregados:** o contador por IP fica na L3 (memória/binding), não no D1; no D1 ficam apenas os contadores por conta e por tenant, que importam para a segurança persistente.
- **Falha fechada para escrita, aberta para leitura:** se a cota de escrita estiver esgotada, a autenticação por código fica indisponível (mensagem clara), mas sessões existentes continuam válidas (leitura) e o login por passkey continua, porque precisa só de leitura + 1 escrita de sessão.

**Risco residual (registrado):** sem a camada L0 (zona com domínio e regras de borda), um atacante distribuído ainda pode esgotar a **cota de requests do Worker** no Free, mesmo sem alcançar o D1. A mitigação completa exige L0 ativa e, em caso de ataques recorrentes, o Workers Paid (gatilho no CLOUDFLARE_LIMITS §8). Testes de carga de abuso só na conta de dev/staging, nunca na de produção.

Auditoria (`audit_logs`): login bem-sucedido, falhas repetidas, bloqueio, passkey adicionada ou removida, recuperação, convite emitido ou consumido.

## 6. CPU e custo [HIPÓTESE — spike 1]

| Operação | Custo esperado | Observação |
|---|---|---|
| Verificação de assinatura ES256/Ed25519 (WebCrypto) | < 1 ms | Operação nativa |
| Parse de CBOR/COSE do autenticador | 1–3 ms | Depende da biblioteca; medir |
| HMAC do código por e-mail | < 0,1 ms | |
| Verificação do Turnstile | subrequest (I/O, não conta CPU) | |

Biblioteca candidata: `@simplewebauthn/server` (usa WebCrypto). **Compatibilidade com o workerd e CPU a confirmar no spike 1**; alternativa: implementação mínima própria de verificação.

## 7. Evolução com Workers Paid

Com CPU de até 30 s por request, senha com Argon2id (WASM) ou PBKDF2 com parâmetros OWASP vira opção **adicional** (nunca substitui passkeys). O teto de 100 mil iterações de PBKDF2 do workerd pode impedir 600 mil iterações mesmo no Paid; nesse caso, Argon2id. A troca é por configuração e uma nova migration de `user_credentials`; não exige reescrever os fluxos.

## 8. Testes previstos

- Unitários: geração e validação de desafios, HMAC do código, janelas de rate limit, política de quarentena.
- Integração (pool workers) [LOCAL]: **nenhuma escrita no D1 quando o Turnstile falha** (contagem de `rows_written` = 0 no D1 local, como verificação lógica); opções de login por passkey sem escrita; disjuntor global ativa ao atingir o teto; resposta idêntica para e-mail existente e inexistente; limites por e-mail, IP e tenant; 5 tentativas → desafio invalidado; credencial do tenant A rejeitada no host do tenant B; convite reutilizado → rejeitado.
- E2E (Playwright com autenticador virtual WebAuthn via CDP): cadastro e login por passkey; login por código com Mailpit; recuperação com quarentena; `/painel/` em domínio próprio → redirecionamento ao host canônico.
- Spike 13: RP ID de domínio-pai em subdomínios, `localhost` e `*.localhost`, comportamento em Chrome, Safari (macOS/iOS), Firefox e Edge.

## 9. Decisões pendentes

- Aprovar ADR-029 (host canônico da equipe + RP ID por superfície) após o spike 13.
- Aprovar ADR-012 (passkeys + código por e-mail) após os spikes 1 e 13.
- Escolher o provedor de e-mail de produção (necessário antes do primeiro deploy de staging com login real).
