import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config';
import type { Env } from '../env';
import { createFixtureDirectory } from './directory';
import { resolveContext } from './resolve';

const env: Env = {
  ASSETS: {} as Fetcher,
  ENVIRONMENT: 'test',
  PLATFORM_ROOT_DOMAIN: 'orbia.test',
  ADMIN_HOST: 'admin.orbia.test',
  RESERVED_SUBDOMAINS: 'admin',
  TENANT_OVERRIDE_ENABLED: 'true',
  PUBLIC_URL_SCHEME: 'http',
  COOKIE_SECURE: 'false',
  WEBAUTHN_RP_ID_TENANT: 'orbia.test',
  WEBAUTHN_RP_ID_ADMIN: 'admin.orbia.test',
  OUTBOX_BATCH_SIZE: '1',
  OUTBOX_WINDOW: '1',
  OUTBOX_PER_TENANT: '1',
  JOB_BATCH_SIZE: '1',
  NOTIFICATIONS_VIA_QUEUE: 'false',
};
const config = parseConfig(env);
const dir = createFixtureDirectory(config);

describe('resolveContext (A5)', () => {
  it('admin.orbia.test → plataforma', () => {
    expect(resolveContext('admin.orbia.test', config, dir, undefined)).toEqual({
      kind: 'platform',
      host: 'admin.orbia.test',
    });
  });

  it.each(['tenant-a', 'tenant-b'])('%s.orbia.test → tenant pelo subdomínio', (slug) => {
    const ctx = resolveContext(`${slug}.orbia.test`, config, dir, undefined);
    expect(ctx).toMatchObject({ kind: 'tenant', domainKind: 'subdomain', viaOverride: false });
    expect(ctx.kind === 'tenant' && ctx.tenant.slug).toBe(slug);
  });

  it('domínio próprio simulado → tenant-a com domainKind custom', () => {
    const ctx = resolveContext('custom-tenant-a.orbia.test', config, dir, undefined);
    expect(ctx).toMatchObject({ kind: 'tenant', domainKind: 'custom' });
  });

  it('host desconhecido → unknown', () => {
    expect(resolveContext('nada.orbia.test', config, dir, undefined)).toEqual({ kind: 'unknown' });
    expect(resolveContext(undefined, config, dir, undefined)).toEqual({ kind: 'unknown' });
  });

  it('override de dev só vale para host sem tenant e slug existente', () => {
    expect(resolveContext('localhost', config, dir, 'tenant-b')).toMatchObject({
      kind: 'tenant',
      viaOverride: true,
    });
    expect(resolveContext('localhost', config, dir, 'inexistente')).toEqual({ kind: 'unknown' });
    // Host de tenant real ignora o cookie de override.
    const ctx = resolveContext('tenant-a.orbia.test', config, dir, 'tenant-b');
    expect(ctx.kind === 'tenant' && ctx.tenant.slug).toBe('tenant-a');
    // Host admin ignora o override (ordem do MULTITENANCY §2).
    expect(resolveContext('admin.orbia.test', config, dir, 'tenant-b').kind).toBe('platform');
  });

  it('override desligado ignora o cookie', () => {
    const off = parseConfig({ ...env, TENANT_OVERRIDE_ENABLED: 'false' });
    expect(resolveContext('localhost', off, dir, 'tenant-b')).toEqual({ kind: 'unknown' });
  });
});
