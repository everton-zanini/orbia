import type { ContentfulStatusCode } from 'hono/utils/http-status';

export type ErrorCode = 'NOT_FOUND' | 'CONFIG_INVALID' | 'EMAIL_SEND_FAILED' | 'INTERNAL';

// Erro tipado da aplicação: o handler global converte em JSON { error: { code, message, requestId } }.
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: ContentfulStatusCode,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

// 404 genérico: não revela se o host, tenant ou rota existe (MULTITENANCY §2).
export const notFound = () => new AppError('NOT_FOUND', 404, 'Não encontrado');
