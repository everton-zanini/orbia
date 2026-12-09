import { z } from 'zod';
import { AppError } from './errors';
import { isValidHostname } from './tenancy/host';
import type { Env } from './env';

// Booleano estrito: só "true" ou "false". Nunca z.coerce.boolean(), que transforma "false" em true.
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const positiveInt = z.coerce.number().int().positive();
// Nome DNS sem porta e sem ponto final; maiúsculas são aceitas e convertidas.
const hostname = z
  .string()
  .transform((v) => v.toLowerCase())
  .refine(
    isValidHostname,
    'hostname inválido (rótulos 1–63 [a-z0-9-], sem hífen nas pontas, até 253)',
  );
const optionalText = z
  .string()
  .optional()
  .transform((v) => (v ? v : undefined));

const environments = ['local', 'development', 'staging', 'production', 'test'] as const;
export type Environment = (typeof environments)[number];

const appConfigSchema = z
  .object({
    ENVIRONMENT: z.enum(environments),
    PLATFORM_ROOT_DOMAIN: hostname,
    ADMIN_HOST: hostname,
    RESERVED_SUBDOMAINS: z.string().transform((v) =>
      v
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
    SAAS_CNAME_TARGET: optionalText,
    CF_ZONE_ID: optionalText,
    TENANT_OVERRIDE_ENABLED: bool,
    PUBLIC_URL_SCHEME: z.enum(['http', 'https']),
    COOKIE_SECURE: bool,
    WEBAUTHN_RP_ID_TENANT: hostname,
    WEBAUTHN_RP_ID_ADMIN: hostname,
    OUTBOX_BATCH_SIZE: positiveInt,
    OUTBOX_WINDOW: positiveInt,
    OUTBOX_PER_TENANT: positiveInt,
    JOB_BATCH_SIZE: positiveInt,
    NOTIFICATIONS_VIA_QUEUE: bool,
    MAILPIT_API_URL: z.url().optional(),
  })
  .superRefine((c, ctx) => {
    const issue = (path: string, message: string) => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };
    const devLike = c.ENVIRONMENT === 'local' || c.ENVIRONMENT === 'test';
    if (c.TENANT_OVERRIDE_ENABLED && !(devLike || c.ENVIRONMENT === 'development')) {
      issue('TENANT_OVERRIDE_ENABLED', 'só permitido em local/development/test (ADR-018)');
    }
    if (!c.COOKIE_SECURE && !devLike) issue('COOKIE_SECURE', 'false só em local/test');
    if (c.PUBLIC_URL_SCHEME === 'http' && !devLike)
      issue('PUBLIC_URL_SCHEME', 'http só em local/test');
    if (c.MAILPIT_API_URL && !devLike) issue('MAILPIT_API_URL', 'Mailpit só em local/test');
    // ADMIN_HOST não pode coincidir com host de tenant: fora da raiz ou com subdomínio reservado.
    const root = c.PLATFORM_ROOT_DOMAIN;
    if (c.ADMIN_HOST === root) issue('ADMIN_HOST', 'não pode ser o domínio raiz');
    if (c.ADMIN_HOST.endsWith(`.${root}`)) {
      const label = c.ADMIN_HOST.slice(0, -(root.length + 1));
      if (label.includes('.') || !c.RESERVED_SUBDOMAINS.includes(label)) {
        issue('ADMIN_HOST', 'subdomínio do admin precisa estar em RESERVED_SUBDOMAINS');
      }
    }
  });

export type AppConfig = Readonly<z.infer<typeof appConfigSchema>>;

export function parseConfig(env: Env): AppConfig {
  const result = appConfigSchema.safeParse(env);
  if (!result.success) {
    console.error(JSON.stringify({ msg: 'config inválida', issues: z.flattenError(result.error) }));
    throw new AppError('CONFIG_INVALID', 500, 'Configuração inválida');
  }
  return Object.freeze(result.data);
}

// Validação uma vez por isolate (ENVIRONMENTS §2): o objeto env é estável dentro do isolate.
let cached: { env: Env; config: AppConfig } | undefined;
export function getConfig(env: Env): AppConfig {
  if (cached?.env !== env) cached = { env, config: parseConfig(env) };
  return cached.config;
}
