import type { Feature } from '../features.ts';
import { aiRoutes } from './assistant/ai.ts';
import { mcpRoutes } from './assistant/mcp.ts';

export const assistant: Feature = {
  routes(api) {
    aiRoutes(api);
    mcpRoutes(api);
  },
};
