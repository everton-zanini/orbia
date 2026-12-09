import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { TeamBootstrap } from '@orbia/contracts';
import { BootstrapScreen } from '@/shared/bootstrap-screen';
import '@/styles/globals.css';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <BootstrapScreen<TeamBootstrap>
      endpoint="/api/t/bootstrap"
      title={(d) => `Olá, ${d.tenant.name}`}
      details={(d) => `Painel da equipe · módulos: ${d.modules.join(', ')}`}
    />
  </StrictMode>,
);
