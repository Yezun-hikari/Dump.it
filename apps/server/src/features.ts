import type { DomainEvent, EngineContext, ID } from '@dumpit/shared';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from './context.ts';
import { assistant } from './features/assistant.ts';
import { content } from './features/content.ts';
import { github } from './features/github.ts';
import { messaging } from './features/messaging.ts';

/** A self-contained part of the server. */
export interface Feature {
  sql?: string; // own tables; becomes one database migration
  routes?(api: FastifyInstance): void;
  /** After every committed command, outside of its transaction. */
  onEvents?(events: DomainEvent[], ctx: EngineContext & { app: AppContext }): void;
  /** Inside the deletion transaction: remove rows of the user. */
  onUserDeleted?(app: AppContext, user_id: ID): void;
  /** Background jobs; returns the function that stops them. The database is closed after it has finished. */
  start?(app: AppContext): () => void | Promise<void>;
}

/** The order must not change, because it is also the order of the migrations. */
export const FEATURES: Feature[] = [content, messaging, assistant, github];
