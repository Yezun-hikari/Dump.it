import type { Lang, NotificationType } from '@dumpit/shared';
import { clean } from '../../mail.ts';

/** Task name without Markdown, the same as in the clients. The limits keep the time linear, because comments come from other people. */
export const plainText = (text: string) => text.replace(/^\* /, '').replace(/\[([^[\]]*)\]\([^)]{0,2000}\)/g, '$1').replace(/(\*\*|__|~~|`)/g, '');

/** Title of a notification. `who` did it, `what` is the name of the task, project or team. */
export function headline(lang: Lang, type: NotificationType, who: string, what: string, about?: { assignee?: string; removed?: string }): string {
  const [a, b] = [clean(who), clean(plainText(what))];
  const de: Record<NotificationType, string> = {
    share_invitation_sent: `${a} lädt dich zu „${b}“ ein`, share_invitation_accepted: `${a} arbeitet jetzt an „${b}“ mit`, share_invitation_rejected: `${a} hat die Einladung zu „${b}“ abgelehnt`,
    user_left_project: `${a} hat „${b}“ verlassen`, user_removed_from_project: about?.removed ? `${a} hat ${clean(about.removed)} aus „${b}“ entfernt` : `${a} hat dich aus „${b}“ entfernt`,
    project_archived: `${a} hat „${b}“ archiviert`, project_moved: `${a} hat „${b}“ verschoben`,
    item_assigned: about?.assignee ? `${a} hat „${b}“ ${clean(about.assignee)} zugewiesen` : `${a} hat dir „${b}“ zugewiesen`,
    item_completed: `${a} hat „${b}“ erledigt`, item_uncompleted: `${a} hat „${b}“ wieder geöffnet`, note_added: `${a} hat „${b}“ kommentiert`,
    workspace_invitation_created: `${a} lädt dich ins Team „${b}“ ein`, workspace_invitation_accepted: `${a} ist dem Team „${b}“ beigetreten`, workspace_invitation_rejected: `${a} hat die Einladung ins Team „${b}“ abgelehnt`,
    removed_from_workspace: `${a} hat dich aus dem Team „${b}“ entfernt`, workspace_deleted: `${a} hat das Team „${b}“ gelöscht`,
    karma_level: `Neues Karma-Level: ${b}`, sync_notice: `„${b}“ liegt jetzt an einem anderen Ort`,
  };
  const en: Record<NotificationType, string> = {
    share_invitation_sent: `${a} invites you to "${b}"`, share_invitation_accepted: `${a} joined "${b}"`, share_invitation_rejected: `${a} declined the invitation to "${b}"`,
    user_left_project: `${a} left "${b}"`, user_removed_from_project: about?.removed ? `${a} removed ${clean(about.removed)} from "${b}"` : `${a} removed you from "${b}"`,
    project_archived: `${a} archived "${b}"`, project_moved: `${a} moved "${b}"`,
    item_assigned: about?.assignee ? `${a} assigned "${b}" to ${clean(about.assignee)}` : `${a} assigned "${b}" to you`,
    item_completed: `${a} completed "${b}"`, item_uncompleted: `${a} reopened "${b}"`, note_added: `${a} commented on "${b}"`,
    workspace_invitation_created: `${a} invites you to the team "${b}"`, workspace_invitation_accepted: `${a} joined the team "${b}"`, workspace_invitation_rejected: `${a} declined the invitation to the team "${b}"`,
    removed_from_workspace: `${a} removed you from the team "${b}"`, workspace_deleted: `${a} deleted the team "${b}"`,
    karma_level: `New karma level: ${b}`, sync_notice: `"${b}" is now in another place`,
  };
  return (lang === 'de' ? de : en)[type];
}

export const somebody = (lang: Lang) => (lang === 'de' ? 'Jemand' : 'Somebody');
export const mailFooter = (lang: Lang, publicUrl: string) =>
  lang === 'de' ? `E-Mails abbestellen:\n${publicUrl}/#/?settings=notifications` : `Unsubscribe from mails:\n${publicUrl}/#/?settings=notifications`;

export const reminderSubject = (lang: Lang, task: string) => `${lang === 'de' ? 'Erinnerung' : 'Reminder'}: ${clean(task)}`;

export function loginMail(lang: Lang, device: string, address: string, at: string, publicUrl: string): { subject: string; text: string } {
  const settings = `${publicUrl}/#/?settings=account`;
  return lang === 'de'
    ? { subject: 'Neue Anmeldung bei Dump.it', text: `In deinem Konto hat sich ein neues Gerät angemeldet.\n\nGerät: ${clean(device)}\nIP-Adresse: ${address}\nZeit: ${at}\n\nWarst du das nicht, ändere sofort dein Passwort:\n${settings}` }
    : { subject: 'New login to Dump.it', text: `A new device logged in to your account.\n\nDevice: ${clean(device)}\nIP address: ${address}\nTime: ${at}\n\nIf this was not you, change your password now:\n${settings}` };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function dayPush(lang: Lang, kind: 'morning' | 'evening', open: string[], completed: number): { title: string; body: string } {
  const de = lang === 'de';
  const names = open.slice(0, 3).map(clean).join(', ') + (open.length > 3 ? ' …' : '');
  const tasks = de ? count(open.length, 'Aufgabe', 'Aufgaben') : count(open.length, 'task', 'tasks');
  if (kind === 'morning') {
    return de ? { title: 'Dein Tag', body: open.length ? `${tasks} für heute: ${names}` : 'Heute steht nichts an.' }
      : { title: 'Your day', body: open.length ? `${tasks} for today: ${names}` : 'Nothing is due today.' };
  }
  const done = de ? `${completed} erledigt` : `${completed} completed`;
  return de ? { title: 'Dein Tagesrückblick', body: open.length ? `${done}, ${tasks} noch offen: ${names}` : `${done}, nichts mehr offen.` }
    : { title: 'Your evening review', body: open.length ? `${done}, ${tasks} left: ${names}` : `${done}, nothing left.` };
}

export function digestMail(lang: Lang, d: { overdue: string[]; today: string[]; yesterday: number; goal: number; publicUrl: string }): { subject: string; text: string } {
  const de = lang === 'de';
  const list = (title: string, lines: string[]) => (lines.length ? [`${title} (${lines.length})\n${lines.slice(0, 50).map((l) => `- ${l}`).join('\n')}${lines.length > 50 ? '\n…' : ''}`] : []);
  const n = d.overdue.length + d.today.length;
  return {
    subject: de ? `Dein Tag: ${count(n, 'Aufgabe', 'Aufgaben')}` : `Your day: ${count(n, 'task', 'tasks')}`,
    text: [
      ...list(de ? 'Überfällig' : 'Overdue', d.overdue), ...list(de ? 'Heute' : 'Today', d.today),
      ...(n ? [] : [de ? 'Heute steht nichts an.' : 'Nothing is due today.']),
      de ? `Gestern erledigt: ${d.yesterday}, Tagesziel: ${d.goal}` : `Completed yesterday: ${d.yesterday}, daily goal: ${d.goal}`,
      `${de ? 'Dump.it öffnen' : 'Open Dump.it'}:\n${d.publicUrl}/#/today`,
    ].join('\n\n'),
  };
}
