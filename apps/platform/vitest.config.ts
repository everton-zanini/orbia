import { defineConfig } from 'vitest/config';

// Só testes unitários puros (decisão de 09/12/2026). pool-workers, cobertura e E2E: etapa 6.
export default defineConfig({
  test: { include: ['worker/**/*.test.ts'], environment: 'node' },
});
