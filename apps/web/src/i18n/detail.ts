import { define } from './define.ts';

export default define({
  title: 'Task', not_found: 'This task does not exist or you have no access.', offline: 'This task is completed and can only be loaded with a connection.', previous: 'Previous task', next: 'Next task', actions: 'Task actions', path: 'Location of the task', subtask_of: 'Sub-task of',
  completed_by: 'Completed {date} by {name}', completed_hint: 'Reopen the task to change it.', reopen: 'Reopen', activity: 'Show activity', created_by: 'Added {date} by {name}',
  edit: 'Edit name and description', description_add: 'Add description', subtasks: 'Sub-tasks', subtask_add: 'Add sub-task', subtasks_completed: ['Show {n} completed', 'Show {n} completed'], subtasks_hide: 'Hide completed', attributes: 'Attributes',
  none_date: 'No date', none_deadline: 'No deadline', none_assignee: 'Nobody', none_labels: 'No labels', none_reminders: 'No reminders',

  comments: 'Comments', project_comments: 'Project comments', no_comments: 'No comments yet', comment_older: ['Show {n} older comment', 'Show {n} older comments'], comment_placeholder: 'Write a comment', comment_send: 'Send', comment_save: 'Save', comment_edited: 'edited',
  comment_menu: 'Comment of {name}', comment_delete_title: 'Delete comment?', comment_delete_text: 'It is removed for everybody and cannot be restored.', comment_discard_title: 'Discard changes?', comment_discard: 'Discard', comment_copy: 'Copy text', comment_link: 'Copy link', comment_link_of: 'Link to the comment of {date}', comment_too_long: 'A comment can have at most {n} characters.', deleted_user: 'Deleted account',
  notify: 'Notify', notify_none: 'nobody', notify_choose: 'Choose who is notified', notify_all: 'Everyone', notify_remove: 'Do not notify {name}',
  react: 'Add reaction', reaction: ['{emoji}, {n} person: {names}', '{emoji}, {n} people: {names}'], emoji_search: 'Search or paste an emoji',
  format: 'Format', format_bold: 'Bold', format_italic: 'Italic', format_strike: 'Strikethrough', format_code: 'Code', format_link: 'Link', format_list: 'List',
  mail_add: 'Add comments by mail', mail_title: 'Address for comments', mail_text: 'Mails to this address become comments on “{name}”. Whoever knows the address can use it. It is shown only this once; you can remove it in the settings.', mail_address: 'Mail address',
  record: 'Record voice message', record_start: 'Start recording', record_stop: 'Stop', record_again: 'Record again', record_use: 'Attach', record_running: 'Recording, {time}', record_name: 'Voice message',
  file_open: 'Open {name}', file_missing: 'The file cannot be loaded right now.', file_image: 'Image {name}',

  share_title: 'Add as comment', share_pick: 'Which task should get the comment?', share_change: 'Choose another task', share_done: 'Comment added',
}, {
  title: 'Aufgabe', not_found: 'Diese Aufgabe gibt es nicht, oder du hast keinen Zugriff.', offline: 'Diese Aufgabe ist erledigt und lässt sich nur mit Verbindung laden.', previous: 'Vorige Aufgabe', next: 'Nächste Aufgabe', actions: 'Aktionen der Aufgabe', path: 'Ort der Aufgabe', subtask_of: 'Unteraufgabe von',
  completed_by: 'Erledigt {date} von {name}', completed_hint: 'Zum Ändern zuerst wieder öffnen.', reopen: 'Wieder öffnen', activity: 'Aktivität anzeigen', created_by: 'Hinzugefügt {date} von {name}',
  edit: 'Name und Beschreibung bearbeiten', description_add: 'Beschreibung hinzufügen', subtasks: 'Unteraufgaben', subtask_add: 'Unteraufgabe hinzufügen', subtasks_completed: ['{n} erledigte anzeigen', '{n} erledigte anzeigen'], subtasks_hide: 'Erledigte ausblenden', attributes: 'Eigenschaften',
  none_date: 'Kein Datum', none_deadline: 'Keine Frist', none_assignee: 'Niemand', none_labels: 'Keine Labels', none_reminders: 'Keine Erinnerungen',

  comments: 'Kommentare', project_comments: 'Projektkommentare', no_comments: 'Noch keine Kommentare', comment_older: ['{n} älteren Kommentar anzeigen', '{n} ältere Kommentare anzeigen'], comment_placeholder: 'Kommentar schreiben', comment_send: 'Senden', comment_save: 'Speichern', comment_edited: 'bearbeitet',
  comment_menu: 'Kommentar von {name}', comment_delete_title: 'Kommentar löschen?', comment_delete_text: 'Er verschwindet für alle und lässt sich nicht wiederherstellen.', comment_discard_title: 'Änderungen verwerfen?', comment_discard: 'Verwerfen', comment_copy: 'Text kopieren', comment_link: 'Link kopieren', comment_link_of: 'Link zum Kommentar vom {date}', comment_too_long: 'Ein Kommentar darf höchstens {n} Zeichen haben.', deleted_user: 'Gelöschtes Konto',
  notify: 'Benachrichtigen', notify_none: 'niemanden', notify_choose: 'Auswählen, wer benachrichtigt wird', notify_all: 'Alle', notify_remove: '{name} nicht benachrichtigen',
  react: 'Reaktion hinzufügen', reaction: ['{emoji}, {n} Person: {names}', '{emoji}, {n} Personen: {names}'], emoji_search: 'Emoji suchen oder einfügen',
  format: 'Formatieren', format_bold: 'Fett', format_italic: 'Kursiv', format_strike: 'Durchgestrichen', format_code: 'Code', format_link: 'Link', format_list: 'Liste',
  mail_add: 'Kommentare per E-Mail hinzufügen', mail_title: 'Adresse für Kommentare', mail_text: 'E-Mails an diese Adresse werden zu Kommentaren bei „{name}“. Wer die Adresse kennt, kann sie nutzen. Sie wird nur dieses eine Mal angezeigt, entfernen kannst du sie in den Einstellungen.', mail_address: 'E-Mail-Adresse',
  record: 'Sprachnachricht aufnehmen', record_start: 'Aufnahme starten', record_stop: 'Beenden', record_again: 'Neu aufnehmen', record_use: 'Anhängen', record_running: 'Aufnahme läuft, {time}', record_name: 'Sprachnachricht',
  file_open: '{name} öffnen', file_missing: 'Die Datei lässt sich gerade nicht laden.', file_image: 'Bild {name}',

  share_title: 'Als Kommentar hinzufügen', share_pick: 'Zu welcher Aufgabe gehört der Kommentar?', share_change: 'Andere Aufgabe wählen', share_done: 'Kommentar hinzugefügt',
});
