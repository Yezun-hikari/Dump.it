import multipart from '@fastify/multipart';
import type { AppContext } from '../context.ts';
import type { Feature } from '../features.ts';
import { activityRoutes, logActivity } from './content/activity.ts';
import { backupRoutes, dailyBackup, removeUnfinished } from './content/backup.ts';
import { cleanFiles, fileRoutes } from './content/files.ts';
import { countKarma, karmaDaily, productivityRoutes } from './content/productivity.ts';
import { templateRoutes } from './content/templates.ts';
import { transferRoutes } from './content/transfer.ts';

const sql = `
  INSERT INTO meta VALUES ('link_secret', lower(hex(randomblob(32))));

  CREATE TABLE file (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, mime TEXT NOT NULL,
    created_at TEXT NOT NULL, unused_since TEXT
  ) STRICT;
  CREATE INDEX entity_file ON entity (json_extract(data, '$.file.id')) WHERE type = 'comment' AND deleted = 0;

  CREATE TABLE activity (
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, type TEXT NOT NULL, object_id TEXT NOT NULL, project_id TEXT, task_id TEXT,
    user_id TEXT NOT NULL, client TEXT NOT NULL, data TEXT NOT NULL
  ) STRICT;
  CREATE INDEX activity_at ON activity (at, id);
  CREATE INDEX activity_project ON activity (project_id, at, id);
  CREATE INDEX activity_task ON activity (task_id) WHERE task_id IS NOT NULL;

  CREATE TABLE karma (user_id TEXT PRIMARY KEY, points REAL NOT NULL, top_level INTEGER NOT NULL, checked_day TEXT) STRICT;
  CREATE TABLE karma_event (
    id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, day TEXT NOT NULL, reason TEXT NOT NULL, delta REAL NOT NULL, task_id TEXT, project_id TEXT
  ) STRICT;
  CREATE INDEX karma_event_day ON karma_event (user_id, day);
  CREATE INDEX karma_event_task ON karma_event (task_id) WHERE task_id IS NOT NULL;
  CREATE TABLE karma_day (user_id TEXT NOT NULL, day TEXT NOT NULL, points REAL NOT NULL, PRIMARY KEY (user_id, day)) STRICT;
  CREATE TABLE goal_met (user_id TEXT NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, goal INTEGER NOT NULL, PRIMARY KEY (user_id, kind, day)) STRICT;
  CREATE TABLE karma_pause (user_id TEXT NOT NULL, from_day TEXT NOT NULL, to_day TEXT NOT NULL, is_open INTEGER NOT NULL) STRICT;
  CREATE INDEX karma_pause_user ON karma_pause (user_id);
`;

async function hourly(app: AppContext, stopped: () => boolean): Promise<void> {
  for (const job of [karmaDaily, cleanFiles, dailyBackup]) {
    if (stopped()) return;
    try {
      await job(app);
    } catch (error) {
      if (!stopped()) app.log.error(error, `${job.name} failed`);
    }
  }
}

export const content: Feature = {
  sql,
  routes(api) {
    // An own scope, so that other features can configure uploads for themselves.
    api.register(async (scope) => {
      await scope.register(multipart);
      for (const routes of [fileRoutes, transferRoutes, templateRoutes, activityRoutes, productivityRoutes, backupRoutes]) routes(scope);
    });
  },
  onEvents(events, ctx) {
    logActivity(events, ctx);
    countKarma(events, ctx);
  },
  onUserDeleted({ db }, user_id) {
    for (const table of ['karma', 'karma_event', 'karma_day', 'goal_met', 'karma_pause']) db.run(`DELETE FROM ${table} WHERE user_id = ?`, user_id);
    db.run(`DELETE FROM activity WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM entity e WHERE e.type = 'project' AND e.id = activity.project_id AND e.deleted = 0)`, user_id);
    // The next cleaning deletes what no comment in a shared project uses.
    db.run(`UPDATE file SET unused_since = '' WHERE user_id = ?`, user_id);
  },
  start(app) {
    let stop = false;
    let running = removeUnfinished(app).catch((error) => app.log.error(error, 'removeUnfinished failed'));
    const run = () => { running = running.then(() => hourly(app, () => stop)); };
    run();
    const timer = setInterval(run, 3_600_000).unref();
    return () => {
      stop = true;
      clearInterval(timer);
      return running; // a backup still needs the database and has files open
    };
  },
};
