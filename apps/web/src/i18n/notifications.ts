import { define } from './define.ts';

/** The titles are the same as in the server's features/messaging/texts.ts. */
export default define({
  unread: 'Unread', all: 'All', read_all: 'Mark all as read', settings: 'Notification settings', mark_read: 'Mark as read', mark_unread: 'Mark as unread', more: 'Show more',
  none_unread: 'Nothing new', none: 'No notifications yet', none_text: 'Here you see what happens in shared projects and teams.', somebody: 'Somebody',
  accepted: 'You have joined “{what}”', invitation_gone: 'This invitation is no longer valid.', invitation_accepted: 'Accepted', invitation_rejected: 'Declined', invitation_deleted: 'Withdrawn',

  share_invitation_sent: '{who} invites you to “{what}”', share_invitation_accepted: '{who} joined “{what}”', share_invitation_rejected: '{who} declined the invitation to “{what}”',
  user_left_project: '{who} left “{what}”', user_removed_from_project: '{who} removed you from “{what}”', user_removed_other: '{who} removed somebody from “{what}”',
  project_archived: '{who} archived “{what}”', project_moved: '{who} moved “{what}”', item_assigned: '{who} assigned “{what}” to you', item_assigned_other: '{who} assigned “{what}” to {assignee}',
  item_completed: '{who} completed “{what}”', item_uncompleted: '{who} reopened “{what}”', note_added: '{who} commented on “{what}”',
  workspace_invitation_created: '{who} invites you to the team “{what}”', workspace_invitation_accepted: '{who} joined the team “{what}”', workspace_invitation_rejected: '{who} declined the invitation to the team “{what}”',
  removed_from_workspace: '{who} removed you from the team “{what}”', workspace_deleted: '{who} deleted the team “{what}”', karma_level: 'New karma level: {what}', sync_notice: '“{what}” is now in another place',

  type_item_assigned: 'Task assigned', type_item_completed: 'Task completed', type_item_uncompleted: 'Task reopened', type_note_added: 'New comment',
  type_share_invitation_sent: 'Invitation to a project', type_share_invitation_accepted: 'Invitation to a project accepted', type_share_invitation_rejected: 'Invitation to a project declined',
  type_user_left_project: 'Somebody left a project', type_user_removed_from_project: 'Somebody removed from a project', type_project_archived: 'Project archived', type_project_moved: 'Project moved',
  type_workspace_invitation_created: 'Invitation to a team', type_workspace_invitation_accepted: 'Invitation to a team accepted', type_workspace_invitation_rejected: 'Invitation to a team declined',
  type_removed_from_workspace: 'Removed from a team', type_workspace_deleted: 'Team deleted',

  morning: 'Your day', morning_text: ['{n} task for today', '{n} tasks for today'], evening: 'Your evening review', evening_done: ['{n} task completed,', '{n} tasks completed,'], evening_left: ['{n} left.', '{n} left.'],
}, {
  unread: 'Ungelesen', all: 'Alle', read_all: 'Alle als gelesen markieren', settings: 'Einstellungen für Benachrichtigungen', mark_read: 'Als gelesen markieren', mark_unread: 'Als ungelesen markieren', more: 'Mehr anzeigen',
  none_unread: 'Nichts Neues', none: 'Noch keine Benachrichtigungen', none_text: 'Hier siehst du, was in geteilten Projekten und Teams passiert.', somebody: 'Jemand',
  accepted: 'Du machst jetzt bei „{what}“ mit', invitation_gone: 'Diese Einladung gilt nicht mehr.', invitation_accepted: 'Angenommen', invitation_rejected: 'Abgelehnt', invitation_deleted: 'Zurückgezogen',

  share_invitation_sent: '{who} lädt dich zu „{what}“ ein', share_invitation_accepted: '{who} arbeitet jetzt an „{what}“ mit', share_invitation_rejected: '{who} hat die Einladung zu „{what}“ abgelehnt',
  user_left_project: '{who} hat „{what}“ verlassen', user_removed_from_project: '{who} hat dich aus „{what}“ entfernt', user_removed_other: '{who} hat jemanden aus „{what}“ entfernt',
  project_archived: '{who} hat „{what}“ archiviert', project_moved: '{who} hat „{what}“ verschoben', item_assigned: '{who} hat dir „{what}“ zugewiesen', item_assigned_other: '{who} hat „{what}“ {assignee} zugewiesen',
  item_completed: '{who} hat „{what}“ erledigt', item_uncompleted: '{who} hat „{what}“ wieder geöffnet', note_added: '{who} hat „{what}“ kommentiert',
  workspace_invitation_created: '{who} lädt dich ins Team „{what}“ ein', workspace_invitation_accepted: '{who} ist dem Team „{what}“ beigetreten', workspace_invitation_rejected: '{who} hat die Einladung ins Team „{what}“ abgelehnt',
  removed_from_workspace: '{who} hat dich aus dem Team „{what}“ entfernt', workspace_deleted: '{who} hat das Team „{what}“ gelöscht', karma_level: 'Neues Karma-Level: {what}', sync_notice: '„{what}“ liegt jetzt an einem anderen Ort',

  type_item_assigned: 'Aufgabe zugewiesen', type_item_completed: 'Aufgabe erledigt', type_item_uncompleted: 'Aufgabe wieder geöffnet', type_note_added: 'Neuer Kommentar',
  type_share_invitation_sent: 'Einladung zu einem Projekt', type_share_invitation_accepted: 'Projekteinladung angenommen', type_share_invitation_rejected: 'Projekteinladung abgelehnt',
  type_user_left_project: 'Jemand hat ein Projekt verlassen', type_user_removed_from_project: 'Jemand wurde aus einem Projekt entfernt', type_project_archived: 'Projekt archiviert', type_project_moved: 'Projekt verschoben',
  type_workspace_invitation_created: 'Einladung in ein Team', type_workspace_invitation_accepted: 'Teameinladung angenommen', type_workspace_invitation_rejected: 'Teameinladung abgelehnt',
  type_removed_from_workspace: 'Aus einem Team entfernt', type_workspace_deleted: 'Team gelöscht',

  morning: 'Dein Tag', morning_text: ['{n} Aufgabe für heute', '{n} Aufgaben für heute'], evening: 'Dein Tagesrückblick', evening_done: ['{n} Aufgabe erledigt,', '{n} Aufgaben erledigt,'], evening_left: ['{n} noch offen.', '{n} noch offen.'],
});
