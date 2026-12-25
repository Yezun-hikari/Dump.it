import type { Command, ID } from '@dumpit/shared';
import type { AppContext } from './context.ts';
import { ApiError, notFound } from './errors.ts';
import { fileRef, mayUseLogo } from './features/content/files.ts';

/** What the engine cannot know. Runs before every command, whatever way it came in. */
export function checkCommand(app: AppContext, user_id: ID, { args }: Command): void {
  if (args.access === 'public' && !app.adminSettings().public_projects) throw new ApiError('forbidden', 'Public projects are switched off on this server');
  if (typeof args.file === 'object' && args.file !== null) args.file = fileRef(app, user_id, args.file);
  if (args.logo_file_id !== undefined && args.logo_file_id !== null && !mayUseLogo(app, user_id, args.logo_file_id)) throw notFound('File');
}
