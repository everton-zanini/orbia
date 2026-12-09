import type { AppConfig } from '../config';
import type { TenantDirectory, TenantDomain } from './directory';

export type RequestContext =
  | { readonly kind: 'platform'; readonly host: string }
  | ({
      readonly kind: 'tenant';
      readonly host: string;
      readonly viaOverride: boolean;
    } & TenantDomain)
  | { readonly kind: 'unknown' };

export const DEV_TENANT_COOKIE = '__dev_tenant';

// Ordem do MULTITENANCY §2: admin → tenant_domains → override de dev (só com a flag) → desconhecido.
export function resolveContext(
  host: string | undefined,
  config: AppConfig,
  directory: TenantDirectory,
  overrideSlug: string | undefined,
): RequestContext {
  if (!host) return { kind: 'unknown' };
  if (host === config.ADMIN_HOST) return { kind: 'platform', host };
  const domain = directory.findByHost(host);
  if (domain) return { kind: 'tenant', host, viaOverride: false, ...domain };
  const tenant =
    config.TENANT_OVERRIDE_ENABLED && overrideSlug ? directory.findBySlug(overrideSlug) : undefined;
  // Override simula o host canônico do tenant (workers.dev/localhost não têm subdomínio por tenant).
  if (tenant) return { kind: 'tenant', host, viaOverride: true, tenant, domainKind: 'subdomain' };
  return { kind: 'unknown' };
}
