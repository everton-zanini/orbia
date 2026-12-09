import { AppError } from '../../errors';

export interface EmailMessage {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

// Envio pela API HTTP do Mailpit (POST /api/v1/send), mecanismo do spike 5 (DECISIONS: "Mailpit via HTTP API").
// Só existe em local/test (config.ts recusa MAILPIT_API_URL fora disso). Provedor de produção: pendente.
export async function sendViaMailpit(baseUrl: string, msg: EmailMessage): Promise<{ id: string }> {
  let res: Response;
  try {
    res = await fetch(new URL('/api/v1/send', baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: { Email: msg.from },
        To: [{ Email: msg.to }],
        Subject: msg.subject,
        Text: msg.text,
      }),
    });
  } catch (cause) {
    console.error(JSON.stringify({ msg: 'mailpit inacessível', cause: String(cause) }));
    throw new AppError('EMAIL_SEND_FAILED', 502, 'Falha ao enviar e-mail');
  }
  if (!res.ok) {
    console.error(JSON.stringify({ msg: 'mailpit recusou', status: res.status }));
    throw new AppError('EMAIL_SEND_FAILED', 502, 'Falha ao enviar e-mail');
  }
  const body: unknown = await res.json();
  const id = typeof body === 'object' && body !== null && 'ID' in body ? body.ID : undefined;
  if (typeof id !== 'string') throw new AppError('EMAIL_SEND_FAILED', 502, 'Resposta inesperada');
  return { id };
}
