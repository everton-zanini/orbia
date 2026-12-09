import { Hono, type Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { requestId } from 'hono/request-id';
import type { AdminBootstrap, PublicBootstrap, TeamBootstrap } from '@orbia/contracts';
import { getConfig, type AppConfig } from './config';
import type { Env } from './env';
import { AppError, notFound } from './errors';
import { sendViaMailpit } from './infra/email/mailpit';
import { modules } from './modules/registry';
import { createFixtureDirectory } from './tenancy/directory';
import { normalizeHost } from './tenancy/host';
import { DEV_TENANT_COOKIE, resolveContext, type RequestContext } from './tenancy/resolve';

type AppEnv = {
  Bindings: Env;
  Variables: { config: AppConfig; ctx: RequestContext; requestId: string };
};

export const app = new Hono<AppEnv>();

app.use(requestId());

app.onError((err, c) => {
  const requestId = c.get('requestId');
  if (err instanceof AppError) {
    return c.json({ error: { code: err.code, message: err.message, requestId } }, err.status);
  }
  console.error(JSON.stringify({ msg: 'erro não tratado', requestId, error: String(err) }));
  return c.json({ error: { code: 'INTERNAL', message: 'Erro interno', requestId } }, 500);
});
app.notFound((c) =>
  c.json(
    { error: { code: 'NOT_FOUND', message: 'Não encontrado', requestId: c.get('requestId') } },
    404,
  ),
);

app.use(async (c, next) => {
  c.set('config', getConfig(c.env));
  await next();
});

// Rotas de desenvolvimento (ADR-018): só existem em local/development/test com override habilitado.
app.use('/__dev/*', async (c, next) => {
  const { ENVIRONMENT, TENANT_OVERRIDE_ENABLED } = c.get('config');
  if (ENVIRONMENT === 'staging' || ENVIRONMENT === 'production' || !TENANT_OVERRIDE_ENABLED) {
    throw notFound();
  }
  await next();
});

app.get('/__dev/tenant/:slug', (c) => {
  const config = c.get('config');
  const slug = c.req.param('slug').toLowerCase();
  if (!createFixtureDirectory(config).findBySlug(slug)) throw notFound();
  setCookie(c, DEV_TENANT_COOKIE, slug, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: config.COOKIE_SECURE,
  });
  return c.redirect('/', 302);
});

app.get('/__dev/tenant', (c) => {
  deleteCookie(c, DEV_TENANT_COOKIE, { path: '/', secure: c.get('config').COOKIE_SECURE });
  return c.redirect('/', 302);
});

// Spike 5: envia uma mensagem fixa ao Mailpit (destinatário fixo, sem entrada do usuário).
app.post('/__dev/email', async (c) => {
  const config = c.get('config');
  if (!config.MAILPIT_API_URL) throw notFound();
  const sent = await sendViaMailpit(config.MAILPIT_API_URL, {
    from: `no-reply@${config.PLATFORM_ROOT_DOMAIN}`,
    to: `dev@${config.PLATFORM_ROOT_DOMAIN}`,
    subject: `Spike 5 — ${c.get('requestId')}`,
    text: 'Mensagem enviada pelo Worker (workerd) ao Mailpit via API HTTP.',
  });
  return c.json(sent, 201);
});

// Resolução de contexto (tenant/plataforma) a partir do Host.
app.use(async (c, next) => {
  const config = c.get('config');
  const host = normalizeHost(c.req.header('host'));
  const override = config.TENANT_OVERRIDE_ENABLED ? getCookie(c, DEV_TENANT_COOKIE) : undefined;
  c.set('ctx', resolveContext(host, config, createFixtureDirectory(config), override));
  await next();
});

app.get('/', (c) => {
  const ctx = c.get('ctx');
  if (ctx.kind === 'platform') return c.redirect('/admin/', 302);
  if (ctx.kind === 'tenant') return c.redirect('/agendar/', 302);
  throw notFound();
});

app.get('/api/public/bootstrap', (c) => {
  const ctx = c.get('ctx');
  if (ctx.kind !== 'tenant') throw notFound();
  const body: PublicBootstrap = {
    tenant: { slug: ctx.tenant.slug, name: ctx.tenant.name },
    domainKind: ctx.domainKind,
  };
  return c.json(body);
});

app.get('/api/t/bootstrap', (c) => {
  const ctx = c.get('ctx');
  // Painel só no host canônico (ADR-029, hipótese): domínio próprio não serve a API da equipe.
  if (ctx.kind !== 'tenant' || ctx.domainKind !== 'subdomain') throw notFound();
  const body: TeamBootstrap = {
    tenant: { slug: ctx.tenant.slug, name: ctx.tenant.name },
    modules: modules.map((m) => m.id),
  };
  return c.json(body);
});

app.get('/api/admin/bootstrap', (c) => {
  if (c.get('ctx').kind !== 'platform') throw notFound();
  const body: AdminBootstrap = { platform: 'Orbia', environment: c.get('config').ENVIRONMENT };
  return c.json(body);
});

// Entradas HTML (run_worker_first): o Worker decide o acesso e devolve o index.html da entrada,
// o que também atende deep links (/painel/qualquer/caminho).
const serveEntry = (c: Context<AppEnv>, entry: string) =>
  c.env.ASSETS.fetch(new Request(new URL(`/${entry}/`, c.req.url), c.req.raw));

app.get('/agendar/*', (c) => {
  if (c.get('ctx').kind !== 'tenant') throw notFound();
  return serveEntry(c, 'agendar');
});

app.get('/painel/*', (c) => {
  const ctx = c.get('ctx');
  if (ctx.kind !== 'tenant') throw notFound();
  if (ctx.domainKind === 'custom') {
    const url = new URL(c.req.url);
    const target = `${c.get('config').PUBLIC_URL_SCHEME}://${ctx.tenant.canonicalHost}${url.port ? `:${url.port}` : ''}${url.pathname}${url.search}`;
    return c.redirect(target, 302);
  }
  return serveEntry(c, 'painel');
});

app.get('/admin/*', (c) => {
  if (c.get('ctx').kind !== 'platform') throw notFound();
  return serveEntry(c, 'admin');
});
