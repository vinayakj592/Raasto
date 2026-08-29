import fs from 'node:fs';
import path from 'node:path';
import { buildApp, createDeps } from './app.js';
import { loadConfig } from './config.js';
import { startSweeper } from './lib/sweeper.js';

async function main(): Promise<void> {
  const config = loadConfig();
  if (!config.clientDistDir) {
    const candidate = path.resolve(process.cwd(), 'client/dist');
    if (fs.existsSync(path.join(candidate, 'index.html'))) {
      config.clientDistDir = candidate;
    }
  }

  const deps = createDeps(config);
  const app = await buildApp(deps);

  deps.hub.startHeartbeat();
  const stopSweeper = startSweeper(
    {
      store: deps.store,
      blobs: deps.blobs,
      hub: deps.hub,
      retentionHours: config.retentionHours,
      toucher: deps.toucher,
      log: app.log,
    },
    config.sweepIntervalMinutes,
  );

  // a dropped promise anywhere must not take the whole server down with it
  process.on('unhandledRejection', (err) => {
    app.log.error({ err }, 'unhandled promise rejection');
  });

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'shutting down');
    stopSweeper();
    deps.hub.stopHeartbeat();
    deps.hub.closeAll();
    await app.close();
    deps.db.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
