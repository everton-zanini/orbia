# DNS, Workers Routes e Cloudflare for SaaS

Guia operacional para STAGING e PRODUCTION. Exemplos usam `orbia.com.br`; substitua pelo domínio real. Fatos citados vêm da documentação oficial da Cloudflare (consultada em 27/11/2026); itens a validar estão marcados **[VALIDAR]**.

## 1. Princípio

**Um Worker por ambiente atende todos os hosts.** Nada de Worker, rota ou registro DNS por cliente (exceto o custom hostname que a Cloudflare exige para domínio próprio). O Worker identifica o tenant pelo header `Host` consultando `tenant_domains`.

```
barbearia.orbia.com.br ─┐
studio.orbia.com.br ────┼─► zona orbia.com.br ─► rota */* ─► Worker orbia-production ─► tenant_domains
admin.orbia.com.br ─────┤
agendamento.cliente.com.br ─(CNAME)─► customers.orbia.com.br ─┘   (custom hostname, Cloudflare for SaaS)
```

## 2. Pré-requisitos

1. Domínio registrado (ex.: Registro.br) com nameservers apontados para a Cloudflare (setup **full**).
2. Zona no plano Free.
3. Universal SSL ativo (padrão).
4. Token de API com permissões mínimas: `Zone > SSL and Certificates: Edit` e `Zone > Zone: Read` na zona (para Custom Hostnames) — guardar como segredo `CF_API_TOKEN` por ambiente. **[VALIDAR escopo exato na F6]**

## 3. Certificados — limite importante

- Universal SSL cobre **o domínio raiz e o primeiro nível** (`orbia.com.br` e `*.orbia.com.br`). Nomes mais profundos (`x.staging.orbia.com.br`) **não recebem certificado válido**.
- Cobrir níveis mais profundos exige **Advanced Certificate Manager** (add-on pago, com Total TLS) ou certificado customizado.
- Consequências no projeto:
  - Tenants sempre em **um nível**: `<slug>.<raiz>`.
  - PWA da equipe em **caminho** (`/painel/`), não em subdomínio.
  - **Staging em outro domínio** (ex.: `orbia-staging.com.br`), não `*.staging.orbia.com.br`.
- O certificado só é servido para registros **proxied** (nuvem laranja).

## 4. DNS da zona da plataforma

| Tipo | Nome | Conteúdo | Proxy | Função |
|---|---|---|---|---|
| AAAA | `*` | `100::` | Proxied | Curinga: todos os subdomínios de tenant + admin |
| AAAA | `customers` | `100::` | Proxied | Fallback origin da Cloudflare for SaaS (destino do CNAME dos clientes) |
| AAAA | `@` (raiz) | `100::` | Proxied | Site institucional / redirecionamento (opcional) |
| MX/TXT | conforme provedor de e-mail | | DNS only | SPF/DKIM/DMARC (F5) |

- `100::` é um registro "sem origem" (originless): o tráfego é atendido pelo Worker, nunca chega a um servidor. A doc de Workers routes diz que é preciso existir registro DNS **proxied** para o host da rota.
- Registros explícitos (`www`, `mail`, etc.) têm precedência sobre o curinga; os subdomínios reservados ficam em `RESERVED_SUBDOMAINS`.

## 5. Workers Routes

Configuradas no `wrangler.jsonc` (seção `env.<ambiente>.routes`), versionadas no git — nada manual no dashboard.

| Padrão | Worker | Motivo |
|---|---|---|
| `*/*` | `orbia-production` | Recomendação da doc de Cloudflare for SaaS: cobre **custom hostnames e os próprios subdomínios**, sem rota por cliente |
| `orbia.com.br/*` (opcional) | outro Worker/Pages ou nenhum | Se o domínio raiz for site institucional separado. A rota mais específica vence |

Regras da doc oficial:

- `*` é o único curinga, casa zero ou mais caracteres; curinga no meio não é permitido.
- `*.orbia.com.br/*` casa subdomínios mas **não** o domínio raiz.
- A rota mais específica vence; rota sem Worker anula padrões menos específicos.
- **Cuidado:** se existir uma rota mais específica sem Worker (ex.: `*.orbia.com.br/*`), requisições de custom hostnames que apontam para ela deixam de passar pelo Worker e podem falhar (522). Manter apenas `*/*` como rota da plataforma.

Por que não Custom Domains do Workers: a doc recomenda Custom Domains quando o Worker é a origem de um host específico, mas o curinga de tenants e os custom hostnames exigem rota com padrão. **[VALIDAR suporte a curinga em Custom Domains — não confirmado]**

## 6. Cloudflare for SaaS (domínio próprio do cliente)

Disponibilidade no Free: sim. **100 custom hostnames incluídos; US$ 0,10/mês por hostname adicional.** No Free: **sem apex** (cliente não pode usar `cliente.com.br` puro, só subdomínio como `agendamento.cliente.com.br`) e sem custom hostname curinga.

### 6.1 Configuração única da zona

1. Dashboard → SSL/TLS → Custom Hostnames → habilitar Cloudflare for SaaS.
2. Definir **fallback origin** = `customers.orbia.com.br` (registro AAAA `100::` proxied, §4).
3. Garantir a rota `*/*` → Worker (§5).
4. Não criar custom hostname igual ao nome da zona (restrição da doc).

### 6.2 Fluxo por cliente (automatizado pela F6)

```
Admin/tenant solicita "agendamento.cliente.com.br"
  │ valida formato, não-apex, não duplicado, limite do plano
  ▼
API Cloudflare: POST /zones/{CF_ZONE_ID}/custom_hostnames
  │ ssl: { method: "http" ou "txt", type: "dv" }
  ▼
tenant_domains (kind=custom, cf_hostname_id, status=pending)
  │ UI mostra ao cliente:
  │   CNAME agendamento.cliente.com.br → customers.orbia.com.br
  │   (+ TXT de validação, se método txt)
  ▼
Cron consulta GET /custom_hostnames/{id} periodicamente
  │ status do hostname + status do certificado
  ▼
ambos "active" → tenant_domains.status = active → host passa a resolver
  │
Remoção: DELETE /custom_hostnames/{id} + linha removida/desativada
```

- Status persistido: `verification_status`, `ssl_status`, `last_checked_at`, `last_error`.
- Nada é marcado ativo sem confirmação da API da Cloudflare (sem simulação).
- Se `SAAS_CNAME_TARGET`/`CF_ZONE_ID`/`CF_API_TOKEN` não estiverem configurados no ambiente, o recurso aparece como **indisponível** na UI.
- Domínio próprio serve **apenas a PWA pública** (`/agendar/`). `/painel/` em domínio próprio redireciona para `https://<slug>.<root>/painel/`, porque passkeys da equipe usam RP ID da plataforma (ADR-029, [AUTHENTICATION.md](AUTHENTICATION.md)).
- `custom_origin_server` por hostname é ignorado quando a rota do Worker casa; qualquer lógica por host fica no Worker (header `Host` ou `request.cf.hostMetadata`).
- O cliente que já usa Cloudflare na própria zona e deixa o CNAME **proxied** também funciona via rota `*/*`. **[VALIDAR em staging]**

### 6.3 Instruções a exibir ao cliente

1. No provedor de DNS do seu domínio, crie: `CNAME agendamento → customers.orbia.com.br`.
2. Se solicitado, crie o registro TXT de validação mostrado na tela.
3. Aguarde a validação (em geral minutos; pode levar até 24 h conforme propagação).
4. Domínio raiz (`cliente.com.br`) não é suportado; use um subdomínio.

## 7. DEVELOPMENT (workers.dev)

- URL: `orbia-development.<subdominio-da-conta>.workers.dev` (formato `<worker>.<conta>.workers.dev`).
- Um único host por Worker; não há subdomínios por tenant. O host responde como admin e tenants são acessados pelo override de dev (`/__dev/tenant/<slug>`), descrito em [ENVIRONMENTS.md](ENVIRONMENTS.md#4-resolução-de-host-por-ambiente).
- Browser Integrity Check é sempre ativo em `workers.dev`; clientes HTTP com user-agent padrão de bibliotecas podem receber erro 1010.
- Sem custom hostnames, sem Cache API útil.

## 8. LOCAL

- `*.localhost` resolve para 127.0.0.1 nos navegadores modernos: `admin.localhost:5173`, `barbearia-demo.localhost:5173`.
- Ferramentas fora do navegador (curl) podem não resolver `*.localhost`; usar `curl -H "Host: barbearia-demo.localhost" http://127.0.0.1:5173/...`.
- Alternativa: `lvh.me` (resolve para 127.0.0.1) — depende de DNS externo, por isso não é o padrão.

## 9. Checklist por ambiente

| Passo | STAGING | PRODUCTION |
|---|---|---|
| Zona na Cloudflare (Free) | `orbia-staging.com.br` | `orbia.com.br` |
| AAAA `*` e `customers` → `100::` proxied | ✔ | ✔ |
| Rota `*/*` → `orbia-staging` / `orbia-production` | ✔ | ✔ |
| Bases D1 próprias + migrations | ✔ | ✔ |
| Segredos (`wrangler secret put … --env`) | ✔ | ✔ |
| Cloudflare for SaaS + fallback origin | ✔ (testes com domínio de teste) | ✔ |
| Seed demo | ✔ | ✘ (só admin inicial) |
| Deploy | CI automático | CI com aprovação manual |

## 10. Custos

| Item | Custo |
|---|---|
| Zonas no plano Free | US$ 0 |
| Domínio de produção + domínio de staging | registro anual de cada domínio |
| Custom hostnames além de 100 (por zona) | US$ 0,10/mês cada |
| Advanced Certificate Manager | não necessário com este desenho |
