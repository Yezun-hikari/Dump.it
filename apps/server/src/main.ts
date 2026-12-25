import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { restore } from './features/content/backup.ts';

const config = loadConfig();
const [command, ...args] = process.argv.slice(2);
if (command === 'restore') {
  try {
    console.log(await restore(config.dataDir, args.find((a) => !a.startsWith('--')), args.includes('--force')));
    process.exit(0);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
const app = buildApp(config);

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    app.close().then(() => process.exit(0), (error) => { app.log.error(error); process.exit(1); });
  });
}
await app.listen({ port: config.port, host: '0.0.0.0' });
