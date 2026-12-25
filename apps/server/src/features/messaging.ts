import type { Feature } from '../features.ts';
import { CALENDAR_SQL, calendarRoutes } from './messaging/calendars.ts';
import { notifyAbout } from './messaging/collaboration.ts';
import { FEED_SQL, feedRoutes } from './messaging/ical-write.ts';
import { MAIL_ADDRESS_SQL, mailAddressRoutes } from './messaging/inbound.ts';
import { geocodeRoutes } from './messaging/geocode.ts';
import { startJobs, wakeJobs } from './messaging/jobs.ts';
import { LOGIN_SQL } from './messaging/login-alert.ts';
import { PUSH_SQL, pushRoutes } from './messaging/push.ts';
import { QUEUE_SQL } from './messaging/queue.ts';
import { SCHEDULE_SQL } from './messaging/schedule.ts';
import { queueWebhooks, WEBHOOK_SQL, webhookRoutes } from './messaging/webhooks.ts';

/** Everything that leaves or enters the server besides the API: notifications, reminders, push, mail, calendars, webhooks. */
export const messaging: Feature = {
  sql: [QUEUE_SQL, SCHEDULE_SQL, PUSH_SQL, WEBHOOK_SQL, FEED_SQL, CALENDAR_SQL, MAIL_ADDRESS_SQL, LOGIN_SQL].join(''),
  routes(api) {
    for (const routes of [pushRoutes, webhookRoutes, feedRoutes, calendarRoutes, mailAddressRoutes, geocodeRoutes]) routes(api);
  },
  onEvents(events, ctx) {
    notifyAbout(ctx.app, events, ctx);
    queueWebhooks(ctx.app, events, ctx);
    wakeJobs(ctx.app);
  },
  onUserDeleted({ db }, user_id) {
    for (const table of ['delivery', 'schedule', 'push_device', 'webhook', 'feed', 'calendar', 'mail_address', 'known_login']) db.run(`DELETE FROM ${table} WHERE user_id = ?`, user_id);
  },
  start: startJobs,
};
