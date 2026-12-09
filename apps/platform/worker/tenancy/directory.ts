import type { AppConfig } from '../config';

export interface TenantRecord {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly canonicalHost: string;
}

export interface TenantDomain {
  readonly tenant: TenantRecord;
  readonly domainKind: 'subdomain' | 'custom';
}

// Porta de leitura de tenants/domínios. Etapa 4/5: adaptador D1 (tenant_domains, tenants) com cache em memória.
export interface TenantDirectory {
  findByHost(host: string): TenantDomain | undefined;
  findBySlug(slug: string): TenantRecord | undefined;
}

// shortcut: tenants fixos em memória (decisão aprovada em 09/12/2026); substituir pelo adaptador D1 na etapa 4/5.
// Hosts derivados da configuração (ADR-016): <slug>.<raiz>; "custom-tenant-a.<raiz>" simula domínio próprio.
export function createFixtureDirectory(config: AppConfig): TenantDirectory {
  const root = config.PLATFORM_ROOT_DOMAIN;
  const tenants: TenantRecord[] = [
    { id: 't_a', slug: 'tenant-a', name: 'Estabelecimento A', canonicalHost: `tenant-a.${root}` },
    { id: 't_b', slug: 'tenant-b', name: 'Estabelecimento B', canonicalHost: `tenant-b.${root}` },
  ];
  const domains = new Map<string, TenantDomain>();
  for (const tenant of tenants)
    domains.set(tenant.canonicalHost, { tenant, domainKind: 'subdomain' });
  const [tenantA] = tenants;
  if (tenantA) domains.set(`custom-tenant-a.${root}`, { tenant: tenantA, domainKind: 'custom' });
  return {
    findByHost: (host) => domains.get(host),
    findBySlug: (slug) => tenants.find((t) => t.slug === slug),
  };
}
