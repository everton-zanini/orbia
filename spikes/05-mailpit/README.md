# Spike 5 — Envio de e-mail do Worker (workerd) para o Mailpit

- **Hipótese:** o Worker executando no workerd local (Cloudflare Vite Plugin) consegue enviar e-mail ao Mailpit pela API HTTP (`POST /api/v1/send`), tanto com o app nativo no Windows quanto com o app no container de dev.
- **Mecanismo previsto:** API HTTP do Mailpit (DECISIONS, "Resultado dos spikes", linha 5). SMTP a partir do workerd (`cloudflare:sockets`) não é o mecanismo previsto e não foi testado.
- **Método:** rota de desenvolvimento `POST /__dev/email` (só `local`/`test`, destinatário fixo) chama `worker/infra/email/mailpit.ts`; o script `smoke.mjs` dispara a rota e confere a mensagem por `GET /api/v1/message/<id>` no Mailpit.
- **Critério de aprovação:** mensagem recebida pelo Mailpit com remetente, destinatário e assunto esperados, nos dois modos (nativo e container); falha do Mailpit retorna erro tipado `502 EMAIL_SEND_FAILED` sem derrubar o Worker.

## Reproduzir

```bash
docker compose up -d                                   # Mailpit
npm run dev                                            # app nativo (porta 5173)
node spikes/05-mailpit/smoke.mjs 5173 http://localhost:8025
docker compose stop mailpit && node spikes/05-mailpit/smoke.mjs 5173 --expect-failure; docker compose start mailpit
```

Container: `docker compose --profile container-dev up -d app` e o mesmo comando a partir do host, ou `docker compose exec app node spikes/05-mailpit/smoke.mjs 5173 http://mailpit:8025`.
