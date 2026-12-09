import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AdminBootstrap } from '@orbia/contracts';
import { BootstrapScreen } from '@/shared/bootstrap-screen';
import '@/styles/globals.css';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <BootstrapScreen<AdminBootstrap>
      endpoint="/api/admin/bootstrap"
      title={() => 'Admin'}
      details={(d) => `${d.platform} · ambiente ${d.environment}`}
    />
  </StrictMode>,
);
