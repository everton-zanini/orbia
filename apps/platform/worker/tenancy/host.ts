// Limites DNS (RFC 1035): rótulo de 1 a 63 caracteres [a-z0-9-] sem hífen nas pontas; nome com até 253.
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// Recebe o nome já em minúsculas, sem porta e sem ponto final.
export function isValidHostname(host: string): boolean {
  return host.length > 0 && host.length <= 253 && host.split('.').every((l) => LABEL.test(l));
}

// Normaliza o header Host (MULTITENANCY §2): minúsculas, sem porta, sem ponto final.
// Nunca lê X-Forwarded-Host: o host vem só do Host recebido pelo Worker.
export function normalizeHost(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const host = raw.trim().toLowerCase();
  if (host.startsWith('[')) return undefined; // IPv6 literal não é host de tenant nem de admin
  const port = /:(\d{1,5})$/.exec(host);
  if (port && Number(port[1]) > 65535) return undefined;
  const name = (port ? host.slice(0, port.index) : host).replace(/\.$/, '');
  return isValidHostname(name) ? name : undefined;
}
