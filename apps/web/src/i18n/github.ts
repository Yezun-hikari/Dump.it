import { define } from './define.ts';

export default define({
  title: 'GitHub', assigned: 'Assigned to me', mentioned: 'Mentioned', created: 'Created by me', pulls: 'Pull requests', issues: 'Issues', unread: 'Unread',
  n_unread: ['{n} unread', '{n} unread'], open: 'Open on GitHub', path: 'Location on GitHub',

  connect: 'Connect with GitHub', connect_text: 'You confirm a short code on GitHub. Your password stays there.', no_device_flow: 'The button for connecting is missing because this server has no GitHub app. The administrator can set GITHUB_CLIENT_ID for it. A personal access token always works.',
  device_text: 'Enter this code on GitHub and allow the access:', device_code: 'Code', device_open: 'Open GitHub', device_waiting: 'Waiting for your confirmation…',
  token: 'Personal access token', token_text: 'You create it at https://github.com/settings/tokens. It is stored encrypted on the server.', token_label: 'Token', token_save: 'Connect',
  token_classic: '**Classic token:** scope `repo`. This one can do everything here.', token_fine: '**Fine-grained token:** read and write for Issues and Pull requests, read for Metadata. It cannot read notifications, so the unread counter is missing.',
  connection: 'Connection', connection_text: 'Only you see your issues here. Dump.it does not store them.', method_oauth: 'Connected through GitHub', method_token: 'Connected with a personal access token',
  disconnect: 'Disconnect', disconnect_title: 'Disconnect GitHub?', disconnect_oauth: 'Dump.it forgets the access and the chosen repositories. Linked tasks stay. You revoke the access itself at https://github.com/settings/applications.', disconnect_token: 'Dump.it forgets the token and the chosen repositories. Linked tasks stay. You delete the token itself at https://github.com/settings/tokens.',
  not_connected: 'Not connected to GitHub', not_connected_text: 'Connect your account to read and answer issues here.', reconnect: 'Connect again', reconnect_text: 'GitHub no longer accepts the access. Connect again to continue.', to_settings: 'To the settings',
  conflict: 'The connection to GitHub has just changed. Please try again.',
  repos: 'Repositories', repos_text: 'The ones you choose get their own entry in the sidebar, at most {n}.', repo_search: 'Search repositories', repos_none: 'No repository found. For a public one, type its full name: owner/name', repos_full: 'You have chosen {n} repositories, more are not possible.', repo_typed: 'Add this repository', repo_unknown: 'This repository does not exist or you have no access.', private: 'Private',

  search: 'Search titles and texts', type: 'Kind', state: 'State', tab_open: 'Open', tab_closed: 'Closed', reload: 'Reload', more: 'Show more', load_failed: 'GitHub could not be loaded', offline: 'You are offline',
  found: ['{n} entry', '{n} entries'], none: 'No issues', none_pulls: 'No pull requests', none_text: 'There is nothing in this list right now.', none_found: 'Nothing found',
  none_unread: 'Nothing new', none_unread_text: 'You have read all messages about issues and pull requests.', unread_unsupported: 'Not available with this token', unread_unsupported_text: 'Fine-grained tokens cannot read notifications.', unread_more: 'There are more unread messages.',
  reason_assign: 'Assigned to you', reason_author: 'Created by you', reason_comment: 'You commented', reason_mention: 'You were mentioned', reason_team_mention: 'Your team was mentioned', reason_review_requested: 'Review requested', reason_state_change: 'Closed or reopened', reason_subscribed: 'Subscribed', reason_manual: 'Subscribed',

  issue: 'Issue', pull: 'Pull request', state_open: 'Open', state_completed: 'Completed', state_skipped: 'Not planned', state_merged: 'Merged', state_draft: 'Draft', state_closed: 'Closed',
  labels: 'Labels', assignees: 'Assignees', label_search: 'Search labels', n_comments: ['{n} comment', '{n} comments'],
  opened_by: 'Opened by {name}, {date}', updated: 'Updated {date}', no_text: 'No description', image: 'Image', video: 'Video', table: 'Table', older: 'Show older comments',
  not_found: 'Not found on GitHub', not_found_text: 'It does not exist, or you have no access.',
  locked: 'This conversation is locked.', no_comment: 'You cannot comment here.', pull_hint: 'Changes, reviews and merging are on GitHub.',
  close: 'Close issue', close_completed: 'As completed', close_skipped: 'As not planned', reopen: 'Reopen',
  task_add: 'Add as task', task_added: 'Task added to the inbox', task_open: 'Open task', task_hint: 'The linked task is completed when the issue is closed. Completing the task does not close the issue.',
  reaction: ['{name}, {n} person', '{name}, {n} people'], reaction_THUMBS_UP: 'Thumbs up', reaction_THUMBS_DOWN: 'Thumbs down', reaction_LAUGH: 'Laugh', reaction_HOORAY: 'Hooray', reaction_CONFUSED: 'Confused', reaction_HEART: 'Heart', reaction_ROCKET: 'Rocket', reaction_EYES: 'Eyes',

  preview: 'Preview', write: 'Continue writing', too_long: 'The text can have at most {n} characters.',
  new: 'New issue', create: 'Create issue', repo: 'Repository', repo_other: 'Another repository…', repo_name: 'Name of the repository', repo_format: 'Enter it as owner/name.', no_create: 'You cannot create issues in this repository.', issue_title: 'Title', issue_text: 'Description',
  discard_title: 'Discard the issue?', discard_text: 'It has not been created yet, your text is lost.',
}, {
  title: 'GitHub', assigned: 'Mir zugewiesen', mentioned: 'Erwähnt', created: 'Von mir erstellt', pulls: 'Pull Requests', issues: 'Issues', unread: 'Ungelesen',
  n_unread: ['{n} ungelesen', '{n} ungelesen'], open: 'Auf GitHub öffnen', path: 'Ort auf GitHub',

  connect: 'Mit GitHub verbinden', connect_text: 'Du bestätigst einen kurzen Code auf GitHub. Dein Passwort bleibt dort.', no_device_flow: 'Der Knopf zum Verbinden fehlt, weil auf diesem Server keine GitHub-App eingerichtet ist. Dafür kann die Serververwaltung GITHUB_CLIENT_ID setzen. Ein persönliches Zugriffstoken geht immer.',
  device_text: 'Gib diesen Code auf GitHub ein und erlaube den Zugriff:', device_code: 'Code', device_open: 'GitHub öffnen', device_waiting: 'Warte auf deine Bestätigung …',
  token: 'Persönliches Zugriffstoken', token_text: 'Du erstellst es unter https://github.com/settings/tokens. Es wird verschlüsselt auf dem Server gespeichert.', token_label: 'Token', token_save: 'Verbinden',
  token_classic: '**Klassisches Token:** Berechtigung `repo`. Damit geht hier alles.', token_fine: '**Fine-grained Token:** Lesen und Schreiben für Issues und Pull requests, Lesen für Metadata. Es kann keine Benachrichtigungen lesen, deshalb fehlt der Zähler für Ungelesenes.',
  connection: 'Verbindung', connection_text: 'Nur du siehst hier deine Issues. Dump.it speichert sie nicht.', method_oauth: 'Über GitHub verbunden', method_token: 'Mit persönlichem Zugriffstoken verbunden',
  disconnect: 'Trennen', disconnect_title: 'GitHub trennen?', disconnect_oauth: 'Dump.it vergisst den Zugriff und die ausgewählten Repositorys. Verknüpfte Aufgaben bleiben. Den Zugriff selbst widerrufst du unter https://github.com/settings/applications.', disconnect_token: 'Dump.it vergisst das Token und die ausgewählten Repositorys. Verknüpfte Aufgaben bleiben. Das Token selbst löschst du unter https://github.com/settings/tokens.',
  not_connected: 'Nicht mit GitHub verbunden', not_connected_text: 'Verbinde dein Konto, um Issues hier zu lesen und zu beantworten.', reconnect: 'Neu verbinden', reconnect_text: 'GitHub nimmt den Zugriff nicht mehr an. Verbinde dich neu, um weiterzumachen.', to_settings: 'Zu den Einstellungen',
  conflict: 'Die Verbindung zu GitHub hat sich gerade geändert. Bitte versuch es noch einmal.',
  repos: 'Repositorys', repos_text: 'Die ausgewählten bekommen einen eigenen Eintrag in der Seitenleiste, höchstens {n}.', repo_search: 'Repositorys suchen', repos_none: 'Kein Repository gefunden. Für ein öffentliches gib den vollen Namen ein: owner/name', repos_full: 'Du hast {n} Repositorys ausgewählt, mehr geht nicht.', repo_typed: 'Dieses Repository hinzufügen', repo_unknown: 'Dieses Repository gibt es nicht, oder du hast keinen Zugriff.', private: 'Privat',

  search: 'Titel und Texte durchsuchen', type: 'Art', state: 'Status', tab_open: 'Offen', tab_closed: 'Geschlossen', reload: 'Neu laden', more: 'Mehr anzeigen', load_failed: 'GitHub ließ sich nicht laden', offline: 'Du bist offline',
  found: ['{n} Eintrag', '{n} Einträge'], none: 'Keine Issues', none_pulls: 'Keine Pull Requests', none_text: 'In dieser Liste ist gerade nichts.', none_found: 'Nichts gefunden',
  none_unread: 'Nichts Neues', none_unread_text: 'Du hast alle Meldungen zu Issues und Pull Requests gelesen.', unread_unsupported: 'Mit diesem Token nicht möglich', unread_unsupported_text: 'Fine-grained Tokens können keine Benachrichtigungen lesen.', unread_more: 'Es gibt weitere ungelesene Meldungen.',
  reason_assign: 'Dir zugewiesen', reason_author: 'Von dir erstellt', reason_comment: 'Du hast kommentiert', reason_mention: 'Du wurdest erwähnt', reason_team_mention: 'Dein Team wurde erwähnt', reason_review_requested: 'Review angefragt', reason_state_change: 'Geschlossen oder wieder geöffnet', reason_subscribed: 'Abonniert', reason_manual: 'Abonniert',

  issue: 'Issue', pull: 'Pull Request', state_open: 'Offen', state_completed: 'Erledigt', state_skipped: 'Nicht geplant', state_merged: 'Gemergt', state_draft: 'Entwurf', state_closed: 'Geschlossen',
  labels: 'Labels', assignees: 'Zugewiesen', label_search: 'Labels suchen', n_comments: ['{n} Kommentar', '{n} Kommentare'],
  opened_by: 'Erstellt von {name}, {date}', updated: 'Geändert {date}', no_text: 'Keine Beschreibung', image: 'Bild', video: 'Video', table: 'Tabelle', older: 'Ältere Kommentare anzeigen',
  not_found: 'Auf GitHub nicht gefunden', not_found_text: 'Das gibt es nicht, oder du hast keinen Zugriff.',
  locked: 'Diese Unterhaltung ist gesperrt.', no_comment: 'Du kannst hier nicht kommentieren.', pull_hint: 'Änderungen, Reviews und das Mergen findest du auf GitHub.',
  close: 'Issue schließen', close_completed: 'Als erledigt', close_skipped: 'Als nicht geplant', reopen: 'Wieder öffnen',
  task_add: 'Als Aufgabe übernehmen', task_added: 'Aufgabe im Eingang hinzugefügt', task_open: 'Aufgabe öffnen', task_hint: 'Wird das Issue geschlossen, wird die verknüpfte Aufgabe abgehakt. Hakst du die Aufgabe ab, bleibt das Issue offen.',
  reaction: ['{name}, {n} Person', '{name}, {n} Personen'], reaction_THUMBS_UP: 'Daumen hoch', reaction_THUMBS_DOWN: 'Daumen runter', reaction_LAUGH: 'Lachen', reaction_HOORAY: 'Hurra', reaction_CONFUSED: 'Verwirrt', reaction_HEART: 'Herz', reaction_ROCKET: 'Rakete', reaction_EYES: 'Augen',

  preview: 'Vorschau', write: 'Weiterschreiben', too_long: 'Der Text darf höchstens {n} Zeichen haben.',
  new: 'Neues Issue', create: 'Issue erstellen', repo: 'Repository', repo_other: 'Anderes Repository …', repo_name: 'Name des Repositorys', repo_format: 'Gib ihn als owner/name ein.', no_create: 'In diesem Repository kannst du keine Issues erstellen.', issue_title: 'Titel', issue_text: 'Beschreibung',
  discard_title: 'Issue verwerfen?', discard_text: 'Es wurde noch nicht erstellt, dein Text geht verloren.',
});
