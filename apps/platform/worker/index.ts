import { app } from './app';
import { getConfig } from './config';
import type { Env } from './env';
import { createExampleJob, createMemoryJobStateStore, runJobs } from './jobs/runner';

const jobStore = createMemoryJobStateStore();
const jobs = [createExampleJob(50)];

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    const config = getConfig(env);
    const results = await runJobs(jobStore, jobs, config.JOB_BATCH_SIZE);
    console.log(JSON.stringify({ msg: 'cron', cron: controller.cron, results }));
  },
} satisfies ExportedHandler<Env>;
