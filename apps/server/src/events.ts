import type { DomainEvent, EngineContext } from '@dumpit/shared';
import type { AppContext } from './context.ts';
import { FEATURES } from './features.ts';

/** Called once after every committed command, outside of its transaction. A failing feature affects neither the command nor the others. */
export function onEvents(events: DomainEvent[], ctx: EngineContext & { app: AppContext }): void {
  for (const feature of FEATURES) {
    try {
      feature.onEvents?.(events, ctx);
    } catch (error) {
      ctx.app.log.error(error, 'onEvents failed');
    }
  }
}
