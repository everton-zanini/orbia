/* global process, console, fetch */
// Spike 5 — Worker (workerd) → Mailpit via API HTTP.
// Uso: node spikes/05-mailpit/smoke.mjs <porta-do-app> <url-do-mailpit> [endereço-do-app=localhost] [--expect-failure]
import { request } from 'node:http';

const [portArg, mailpitArg, addressArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const port = Number(portArg ?? 5173);
const mailpit = mailpitArg ?? 'http://localhost:8025';
const address = addressArg ?? 'localhost';
const expectFailure = process.argv.includes('--expect-failure');

const res = await new Promise((resolve, reject) => {
  const req = request(
    {
      host: address,
      port,
      path: '/__dev/email',
      method: 'POST',
      headers: { host: `localhost:${port}` },
    },
    (r) => {
      let body = '';
      r.setEncoding('utf8');
      r.on('data', (c) => (body += c));
      r.on('end', () => resolve({ status: r.statusCode, body }));
    },
  );
  req.on('error', reject);
  req.end();
});
console.log(`POST /__dev/email → ${String(res.status)} ${res.body}`);

if (expectFailure) {
  const ok = res.status === 502 && JSON.parse(res.body).error.code === 'EMAIL_SEND_FAILED';
  console.log(
    ok ? 'OK   falha tipada com Mailpit indisponível' : 'FAIL esperado 502 EMAIL_SEND_FAILED',
  );
  process.exit(ok ? 0 : 1);
}

if (res.status !== 201) process.exit(1);
const { id } = JSON.parse(res.body);
const msg = await (await fetch(`${mailpit}/api/v1/message/${id}`)).json();
const ok =
  msg.ID === id &&
  msg.To?.[0]?.Address === 'dev@localhost' &&
  msg.From?.Address === 'no-reply@localhost' &&
  String(msg.Subject).startsWith('Spike 5');
console.log(
  `Mailpit: ID=${msg.ID} From=${msg.From?.Address} To=${msg.To?.[0]?.Address} Subject="${msg.Subject}" Date=${msg.Date}`,
);
console.log(ok ? 'OK   mensagem recebida pelo Mailpit' : 'FAIL mensagem não confere');
process.exit(ok ? 0 : 1);
