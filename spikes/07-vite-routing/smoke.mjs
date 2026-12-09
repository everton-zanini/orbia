/* global process, console */
// Spike 7 — matriz host × caminho contra o servidor local (vite dev ou vite preview).
// Uso: node spikes/07-vite-routing/smoke.mjs <porta> [endereço=127.0.0.1]
// O Host é enviado no header (ferramentas fora do navegador não resolvem *.localhost; DNS_ROUTING §8).
import { request } from 'node:http';

const port = Number(process.argv[2] ?? 5173);
const address = process.argv[3] ?? 'localhost';

function get(host, path, { method = 'GET', cookie } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { host: `${host}:${port}`, accept: 'text/html,application/json' };
    if (cookie) headers.cookie = cookie;
    const req = request({ host: address, port, path, method, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

const html = (title) => (r) =>
  r.status === 200 && r.body.includes(`<title>Orbia — ${title}</title>`);
const json = (pred) => (r) => {
  if (r.status !== 200) return false;
  try {
    return pred(JSON.parse(r.body));
  } catch {
    return false;
  }
};
const status = (code) => (r) => r.status === code;
const redirect = (location) => (r) => r.status === 302 && r.headers.location === location;
const nf = status(404);

const T = (h) => `${h}.localhost`;
const cases = [
  // admin
  [T('admin'), '/', redirect('/admin/')],
  [T('admin'), '/admin/', html('Admin')],
  [T('admin'), '/admin/tenants/123', html('Admin')],
  [T('admin'), '/agendar/', nf],
  [T('admin'), '/painel/', nf],
  [
    T('admin'),
    '/api/admin/bootstrap',
    json((d) => d.platform === 'Orbia' && d.environment === 'local'),
  ],
  [T('admin'), '/api/t/bootstrap', nf],
  [T('admin'), '/api/public/bootstrap', nf],
  // tenants pelo subdomínio
  ...['tenant-a', 'tenant-b'].flatMap((slug) => [
    [T(slug), '/', redirect('/agendar/')],
    [T(slug), '/agendar/', html('Agendamento')],
    [T(slug), '/agendar/servicos/corte', html('Agendamento')],
    [T(slug), '/painel/', html('Painel')],
    [T(slug), '/painel/agenda/2026-12-09?unidade=1', html('Painel')],
    [T(slug), '/admin/', nf],
    [
      T(slug),
      '/api/public/bootstrap',
      json((d) => d.tenant.slug === slug && d.domainKind === 'subdomain'),
    ],
    [
      T(slug),
      '/api/t/bootstrap',
      json((d) => d.tenant.slug === slug && d.modules.includes('core.health')),
    ],
    [T(slug), '/api/admin/bootstrap', nf],
  ]),
  // domínio próprio simulado do tenant-a
  [T('custom-tenant-a'), '/', redirect('/agendar/')],
  [T('custom-tenant-a'), '/agendar/', html('Agendamento')],
  [
    T('custom-tenant-a'),
    '/api/public/bootstrap',
    json((d) => d.tenant.slug === 'tenant-a' && d.domainKind === 'custom'),
  ],
  [
    T('custom-tenant-a'),
    '/painel/agenda?x=1',
    redirect(`http://tenant-a.localhost:${port}/painel/agenda?x=1`),
  ],
  [T('custom-tenant-a'), '/api/t/bootstrap', nf],
  [T('custom-tenant-a'), '/admin/', nf],
  // host desconhecido e host sem tenant (sem override)
  ...['nada.localhost', 'localhost'].flatMap((h) =>
    ['/', '/agendar/', '/painel/', '/admin/', '/api/public/bootstrap'].map((p) => [h, p, nf]),
  ),
  // rota inexistente
  [T('tenant-a'), '/nao-existe', (r) => nf(r) && JSON.parse(r.body).error.code === 'NOT_FOUND'],
];

const rows = [];
let failures = 0;
for (const [host, path, check] of cases) {
  const r = await get(host, path);
  const ok = check(r);
  if (!ok) failures++;
  rows.push(
    `${ok ? 'OK  ' : 'FAIL'} ${String(r.status)} ${host} ${path}${r.headers.location ? ` → ${r.headers.location}` : ''}`,
  );
}

// Override de dev (ADR-018) e cookies.
const set = await get('localhost', '/__dev/tenant/tenant-b');
const setCookie = String(set.headers['set-cookie'] ?? '');
const cookieOk =
  set.status === 302 &&
  /^__dev_tenant=tenant-b;/.test(setCookie) &&
  /HttpOnly/.test(setCookie) &&
  /SameSite=Lax/.test(setCookie) &&
  /Path=\//.test(setCookie) &&
  !/Domain=/i.test(setCookie);
const withCookie = await get('localhost', '/api/t/bootstrap', { cookie: '__dev_tenant=tenant-b' });
const overrideOk =
  withCookie.status === 200 && JSON.parse(withCookie.body).tenant.slug === 'tenant-b';
const ignored = await get(T('tenant-a'), '/api/public/bootstrap', {
  cookie: '__dev_tenant=tenant-b',
});
const ignoredOk = JSON.parse(ignored.body).tenant.slug === 'tenant-a';
const clear = await get('localhost', '/__dev/tenant');
const clearOk =
  clear.status === 302 && /__dev_tenant=;.*Max-Age=0/.test(String(clear.headers['set-cookie']));
const unknownSlug = await get('localhost', '/__dev/tenant/inexistente');
const requestIdOk = typeof withCookie.headers['x-request-id'] === 'string';
for (const [name, ok, detail] of [
  ['override grava cookie host-only HttpOnly/SameSite=Lax', cookieOk, setCookie],
  ['override resolve tenant-b em localhost', overrideOk, withCookie.status],
  ['cookie de override ignorado em host de tenant', ignoredOk, ignored.body],
  ['override limpa cookie', clearOk, String(clear.headers['set-cookie'])],
  ['override com slug inexistente → 404', unknownSlug.status === 404, unknownSlug.status],
  ['header X-Request-Id presente', requestIdOk, withCookie.headers['x-request-id']],
]) {
  if (!ok) failures++;
  rows.push(`${ok ? 'OK  ' : 'FAIL'} ${name} (${String(detail)})`);
}

console.log(rows.join('\n'));
console.log(
  `\n${String(rows.length - failures)}/${String(rows.length)} OK (porta ${String(port)})`,
);
process.exit(failures ? 1 : 0);
