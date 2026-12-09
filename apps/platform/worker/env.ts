// Bindings e variáveis do Worker (ENVIRONMENTS §2). Valores chegam como string e são validados em config.ts.
export interface Env {
  ASSETS: Fetcher;
  ENVIRONMENT?: string;
  PLATFORM_ROOT_DOMAIN?: string;
  ADMIN_HOST?: string;
  RESERVED_SUBDOMAINS?: string;
  SAAS_CNAME_TARGET?: string;
  CF_ZONE_ID?: string;
  TENANT_OVERRIDE_ENABLED?: string;
  PUBLIC_URL_SCHEME?: string;
  COOKIE_SECURE?: string;
  WEBAUTHN_RP_ID_TENANT?: string;
  WEBAUTHN_RP_ID_ADMIN?: string;
  OUTBOX_BATCH_SIZE?: string;
  OUTBOX_WINDOW?: string;
  OUTBOX_PER_TENANT?: string;
  JOB_BATCH_SIZE?: string;
  NOTIFICATIONS_VIA_QUEUE?: string;
  MAILPIT_API_URL?: string;
}
