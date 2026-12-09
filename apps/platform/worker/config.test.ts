import { describe, expect, it } from 'vitest';
import { parseConfig } from './config';
import type { Env } from './env';

const base: Env = {
  ASSETS: {} as Fetcher,
  ENVIRONMENT: 'test',
  PLATFORM_ROOT_DOMAIN: 'orbia.test',
  ADMIN_HOST: 'admin.orbia.test',
  RESERVED_SUBDOMAINS: 'admin,www,api',
  TENANT_OVERRIDE_ENABLED: 'true',
  PUBLIC_URL_SCHEME: 'http',
  COOKIE_SECURE: 'false',
  WEBAUTHN_RP_ID_TENANT: 'orbia.test',
  WEBAUTHN_RP_ID_ADMIN: 'admin.orbia.test',
  OUTBOX_BATCH_SIZE: '1',
  OUTBOX_WINDOW: '10',
  OUTBOX_PER_TENANT: '1',
  JOB_BATCH_SIZE: '1',
  NOTIFICATIONS_VIA_QUEUE: 'false',
};
const secure: Env = {
  ...base,
  TENANT_OVERRIDE_ENABLED: 'false',
  PUBLIC_URL_SCHEME: 'https',
  COOKIE_SECURE: 'true',
};

describe('parseConfig', () => {
  it('aceita a configuração de teste e converte tipos', () => {
    const c = parseConfig(base);
    expect(c.TENANT_OVERRIDE_ENABLED).toBe(true);
    expect(c.COOKIE_SECURE).toBe(false);
    expect(c.JOB_BATCH_SIZE).toBe(1);
    expect(c.RESERVED_SUBDOMAINS).toEqual(['admin', 'www', 'api']);
    expect(Object.isFrozen(c)).toBe(true);
  });

  it('"false" vira false (sem coerção de string não vazia para true)', () => {
    expect(parseConfig({ ...base, NOTIFICATIONS_VIA_QUEUE: 'false' }).NOTIFICATIONS_VIA_QUEUE).toBe(
      false,
    );
  });

  it('recusa booleanos fora de "true"/"false"', () => {
    expect(() => parseConfig({ ...base, COOKIE_SECURE: '0' })).toThrow('Configuração inválida');
  });

  it.each(['staging', 'production'])('%s aceita a configuração segura', (env) => {
    expect(parseConfig({ ...secure, ENVIRONMENT: env }).ENVIRONMENT).toBe(env);
  });

  it.each([
    ['TENANT_OVERRIDE_ENABLED', 'true'],
    ['COOKIE_SECURE', 'false'],
    ['PUBLIC_URL_SCHEME', 'http'],
    ['MAILPIT_API_URL', 'http://localhost:8025'],
  ])('staging e production recusam %s=%s (A7)', (key, value) => {
    for (const env of ['staging', 'production']) {
      expect(() => parseConfig({ ...secure, ENVIRONMENT: env, [key]: value })).toThrow();
    }
  });

  it('development aceita override, mas não http nem cookie inseguro', () => {
    const dev = { ...secure, ENVIRONMENT: 'development', TENANT_OVERRIDE_ENABLED: 'true' };
    expect(parseConfig(dev).TENANT_OVERRIDE_ENABLED).toBe(true);
    expect(() => parseConfig({ ...dev, COOKIE_SECURE: 'false' })).toThrow();
    expect(() => parseConfig({ ...dev, PUBLIC_URL_SCHEME: 'http' })).toThrow();
  });

  it('recusa ADMIN_HOST igual à raiz ou em subdomínio não reservado', () => {
    expect(() => parseConfig({ ...base, ADMIN_HOST: 'orbia.test' })).toThrow();
    expect(() => parseConfig({ ...base, ADMIN_HOST: 'painel.orbia.test' })).toThrow();
    expect(() => parseConfig({ ...base, ADMIN_HOST: 'x.admin.orbia.test' })).toThrow();
  });

  it('aceita hostname em maiúsculas e converte para minúsculas', () => {
    const c = parseConfig({
      ...base,
      PLATFORM_ROOT_DOMAIN: 'Orbia.Test',
      ADMIN_HOST: 'ADMIN.orbia.test',
    });
    expect(c.PLATFORM_ROOT_DOMAIN).toBe('orbia.test');
    expect(c.ADMIN_HOST).toBe('admin.orbia.test');
    expect(
      parseConfig({ ...base, PLATFORM_ROOT_DOMAIN: 'localhost', ADMIN_HOST: 'admin.localhost' })
        .ADMIN_HOST,
    ).toBe('admin.localhost');
  });

  it.each([
    'orbia..test',
    '-orbia.test',
    'orbia-.test',
    'orbia_test.com',
    'orbia.test:8080',
    'orbia.test.',
    'https://orbia.test',
    `${'a'.repeat(64)}.test`,
    Array.from({ length: 4 }, () => 'a'.repeat(63)).join('.'),
  ])('recusa hostname inválido em PLATFORM_ROOT_DOMAIN: %s', (value) => {
    expect(() => parseConfig({ ...base, PLATFORM_ROOT_DOMAIN: value })).toThrow();
  });

  it('valida também ADMIN_HOST e os RP IDs', () => {
    expect(() => parseConfig({ ...base, ADMIN_HOST: 'admin..orbia.test' })).toThrow();
    expect(() => parseConfig({ ...base, WEBAUTHN_RP_ID_TENANT: 'orbia.test:443' })).toThrow();
    expect(() => parseConfig({ ...base, WEBAUTHN_RP_ID_ADMIN: '-admin.orbia.test' })).toThrow();
  });

  it('recusa variáveis obrigatórias vazias (ambientes remotos sem domínio falham no boot)', () => {
    expect(() =>
      parseConfig({ ...secure, ENVIRONMENT: 'staging', PLATFORM_ROOT_DOMAIN: '' }),
    ).toThrow();
  });
});
