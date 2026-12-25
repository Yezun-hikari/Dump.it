import type { Completion } from '@dumpit/shared';

/** Is this the completion that reaches the goal? Older ones that are only loaded now do not count. */
export function justReached(before: Completion[], after: Completion[], goal: number, now: number): boolean {
  const known = new Set(before.map((c) => c.id));
  const fresh = after.filter((c) => !known.has(c.id) && Math.abs(now - Date.parse(c.completed_at)) < 30_000);
  return goal > 0 && fresh.length > 0 && after.length >= goal && after.length - fresh.length < goal;
}
