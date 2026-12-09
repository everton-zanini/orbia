import { describe, expect, it } from 'vitest';
import { isValidHostname, normalizeHost } from './host';

const label63 = 'a'.repeat(63);
// 4 rótulos de 63 + 3 pontos = 255 caracteres; 3 rótulos de 63 + 61 = 253.
const host253 = [label63, label63, label63, 'a'.repeat(61)].join('.');

describe('normalizeHost', () => {
  it.each([
    ['localhost', 'localhost'],
    ['localhost:5173', 'localhost'],
    ['localhost:65535', 'localhost'],
    ['Tenant-A.Localhost:5173', 'tenant-a.localhost'],
    ['admin.orbia.test.', 'admin.orbia.test'],
    ['admin.orbia.test.:443', 'admin.orbia.test'],
    ['  tenant-b.orbia.test  ', 'tenant-b.orbia.test'],
    ['a1-b2.x9.orbia.test', 'a1-b2.x9.orbia.test'],
    [`${label63}.orbia.test`, `${label63}.orbia.test`],
    [host253, host253],
  ])('%s → %s', (raw, expected) => {
    expect(normalizeHost(raw)).toBe(expected);
  });

  it.each([
    undefined,
    '',
    '.',
    ':5173',
    '[::1]:5173',
    'evil.test/x',
    'a b.test',
    'tenant_a.orbia.test',
    'a..orbia.test',
    '.orbia.test',
    'orbia.test..',
    '-tenant.orbia.test',
    'tenant-.orbia.test',
    `${label63}a.orbia.test`,
    `${host253}a`,
    'orbia.test:',
    'orbia.test:123456',
    'localhost:65536',
    'tenant-a.localhost:99999',
    'orbia.test:80:80',
  ])('rejeita %s', (raw) => {
    expect(normalizeHost(raw)).toBeUndefined();
  });
});

describe('isValidHostname', () => {
  it('não aceita maiúsculas, porta nem ponto final (espera o nome já normalizado)', () => {
    expect(isValidHostname('Orbia.test')).toBe(false);
    expect(isValidHostname('orbia.test:80')).toBe(false);
    expect(isValidHostname('orbia.test.')).toBe(false);
  });
});
