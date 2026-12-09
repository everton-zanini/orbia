import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { PublicBootstrap } from '@orbia/contracts';
import { BootstrapScreen } from '@/shared/bootstrap-screen';
import '@/styles/globals.css';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <BootstrapScreen<PublicBootstrap>
      endpoint="/api/public/bootstrap"
      title={(d) => `Olá, ${d.tenant.name}`}
      details={(d) => `Agendamento público · domínio ${d.domainKind}`}
    />
  </StrictMode>,
);
