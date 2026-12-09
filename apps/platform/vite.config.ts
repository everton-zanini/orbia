import { fileURLToPath } from 'node:url';
import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Container de dev (docker-compose, perfil container-dev): VITE_HOST=0.0.0.0, VITE_USE_POLLING=true
// e MAILPIT_API_URL=http://mailpit:8025.
// Dev nativo: escuta só em localhost e usa o MAILPIT_API_URL do wrangler.jsonc.
const host = process.env['VITE_HOST'];
const mailpitUrl = process.env['MAILPIT_API_URL'];
// Bind mount do Windows não propaga eventos de arquivo ao container: polling só quando pedido (ADR-011).
const usePolling = process.env['VITE_USE_POLLING'] === 'true';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare(
      mailpitUrl ? { config: (c) => ({ vars: { ...c.vars, MAILPIT_API_URL: mailpitUrl } }) } : {},
    ),
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Entradas HTML só no ambiente client; o ambiente do Worker tem a própria entrada (main do wrangler.jsonc).
  environments: {
    client: {
      build: {
        rolldownOptions: {
          input: {
            agendar: fileURLToPath(new URL('./agendar/index.html', import.meta.url)),
            painel: fileURLToPath(new URL('./painel/index.html', import.meta.url)),
            admin: fileURLToPath(new URL('./admin/index.html', import.meta.url)),
          },
        },
      },
    },
  },
  server: {
    ...(host ? { host } : {}),
    ...(usePolling ? { watch: { usePolling: true, interval: 300 } } : {}),
    port: 5173,
    strictPort: true,
  },
  preview: { ...(host ? { host } : {}), port: 4173, strictPort: true },
});
