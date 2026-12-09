import { z } from 'zod';

// Bootstraps simplificados da F1 etapa 3 (F1_PLAN §3). Branding, módulos efetivos e permissões entram na F2.
const tenantSummary = z.object({ slug: z.string(), name: z.string() });

export const publicBootstrapSchema = z.object({
  tenant: tenantSummary,
  domainKind: z.enum(['subdomain', 'custom']),
});

export const teamBootstrapSchema = z.object({
  tenant: tenantSummary,
  modules: z.array(z.string()),
});

export const adminBootstrapSchema = z.object({
  platform: z.literal('Orbia'),
  environment: z.string(),
});

export type PublicBootstrap = z.infer<typeof publicBootstrapSchema>;
export type TeamBootstrap = z.infer<typeof teamBootstrapSchema>;
export type AdminBootstrap = z.infer<typeof adminBootstrapSchema>;
