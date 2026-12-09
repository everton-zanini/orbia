// Agendador limitado (ADR-027): cada execução do cron processa no máximo `batchSize` itens por job
// e grava o progresso; o trabalho converge ao longo de várias execuções.
export interface JobState {
  readonly cursor: number;
  readonly done: boolean;
}

// Etapa 5: adaptador D1 sobre control.job_state (cursor + lease).
export interface JobStateStore {
  get(jobId: string): Promise<JobState | undefined>;
  put(jobId: string, state: JobState): Promise<void>;
}

export interface Job {
  readonly id: string;
  // Processa até `limit` itens a partir de `cursor`; retorna o novo cursor e se terminou.
  step(cursor: number, limit: number): Promise<JobState>;
}

export async function runJobs(store: JobStateStore, jobs: readonly Job[], batchSize: number) {
  const results: { id: string; state: JobState; skipped: boolean }[] = [];
  for (const job of jobs) {
    const current = (await store.get(job.id)) ?? { cursor: 0, done: false };
    if (current.done) {
      results.push({ id: job.id, state: current, skipped: true });
      continue;
    }
    const next = await job.step(current.cursor, batchSize);
    await store.put(job.id, next);
    results.push({ id: job.id, state: next, skipped: false });
  }
  return results;
}

// shortcut: estado em memória do isolate (decisão aprovada em 09/12/2026); some ao reciclar o isolate.
// Substituir por D1 (control.job_state) na etapa 5.
export function createMemoryJobStateStore(): JobStateStore {
  const states = new Map<string, JobState>();
  return {
    get: (id) => Promise.resolve(states.get(id)),
    put: (id, state) => {
      states.set(id, state);
      return Promise.resolve();
    },
  };
}

// Job de exemplo: percorre itens sintéticos 0..total-1 em lotes (base do spike 11).
// NÃO é idempotente diante de falhas: se o efeito (push) ocorrer e o store.put falhar, a próxima
// execução reprocessa o mesmo lote. Idempotência real, lease e recuperação ficam para a etapa 5.
export function createExampleJob(total: number, processed: number[] = []): Job {
  return {
    id: 'core.health.example',
    step: (cursor, limit) => {
      const end = Math.min(cursor + limit, total);
      for (let i = cursor; i < end; i++) processed.push(i);
      return Promise.resolve({ cursor: end, done: end >= total });
    },
  };
}
