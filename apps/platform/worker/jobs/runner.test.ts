import { describe, expect, it } from 'vitest';
import { createExampleJob, createMemoryJobStateStore, runJobs } from './runner';

// Estes testes demonstram progressão sequencial do cursor e convergência com estado em memória.
// Não demonstram idempotência diante de falhas (efeito aplicado e cursor não salvo): etapa 5.
describe('runJobs', () => {
  it('progride em sequência e converge com lote = 1, estado em memória (base do A12)', async () => {
    const store = createMemoryJobStateStore();
    const processed: number[] = [];
    const job = createExampleJob(3, processed);
    for (let i = 0; i < 5; i++) await runJobs(store, [job], 1);
    expect(processed).toEqual([0, 1, 2]);
    expect(await store.get(job.id)).toEqual({ cursor: 3, done: true });
  });

  it('job concluído é ignorado nas execuções seguintes', async () => {
    const store = createMemoryJobStateStore();
    const job = createExampleJob(2);
    await runJobs(store, [job], 10);
    const [result] = await runJobs(store, [job], 10);
    expect(result?.skipped).toBe(true);
  });
});
