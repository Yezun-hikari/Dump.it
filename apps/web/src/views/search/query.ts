import type { Lang } from '@dumpit/shared';

/** A name inside a filter query. */
export const escapeName = (name: string) => name.replace(/[\\&|!(),*]/g, '\\$&');
export const assignedQuery = (email: string, workspace: string, overdue: boolean, lang: Lang) =>
  `${lang === 'de' ? 'zugewiesen an' : 'assigned to'}: ${escapeName(email)} & workspace: ${escapeName(workspace)}${overdue ? ` & ${lang === 'de' ? 'überfällig' : 'overdue'}` : ''}`;
