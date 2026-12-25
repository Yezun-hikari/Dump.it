import { existsSync } from 'node:fs';

// electron-builder silently packs an app without a UI when the folder is missing.
if (!existsSync(new URL('../../web/dist/index.html', import.meta.url))) {
  console.error('apps/web/dist is missing. Run "npm run build -w apps/web" in the repository root first.');
  process.exit(1);
}
