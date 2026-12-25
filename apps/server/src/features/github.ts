import type { Feature } from '../features.ts';
import { accountRoutes, forget, GITHUB_ACCOUNT_SQL, refreshesDone } from './github/account.ts';
import { itemRoutes } from './github/items.ts';
import { GITHUB_LINK_SQL, startPolling, taskRoutes } from './github/tasks.ts';
import { unreadRoutes } from './github/unread.ts';

/** Issues and pull requests of GitHub, see docs/API-GITHUB.md. Every call uses the token of the user, nothing of the content is stored. */
export const github: Feature = {
  sql: GITHUB_ACCOUNT_SQL + GITHUB_LINK_SQL,
  routes(api) {
    for (const routes of [accountRoutes, itemRoutes, taskRoutes, unreadRoutes]) routes(api);
  },
  onUserDeleted(app, user_id) {
    for (const table of ['github_account', 'github_link']) app.db.run(`DELETE FROM ${table} WHERE user_id = ?`, user_id);
    forget(app, user_id);
  },
  start(app) {
    const stop = startPolling(app);
    return async () => {
      await stop();
      await refreshesDone(app);
    };
  },
};
