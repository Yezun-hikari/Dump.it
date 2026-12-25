import type { Lang } from '@dumpit/shared';
import { define } from './define.ts';

export default define({
  // filters & labels
  my_filters: 'My filters', team_filters: 'Filters of {name}', labels: 'Labels', shared_labels: 'Shared labels', shared_hint: 'These labels come with tasks of shared projects. They exist as long as an open task uses them.',
  filter_add: 'New filter', filter_edit: 'Edit filter', label_add: 'New label', label_edit: 'Edit label', no_filters: 'A filter collects tasks from all projects, for example “today & p1”.', no_team_filters: 'No filters yet. Everyone in the team sees the same query, but only tasks from their own projects.', no_labels: 'Labels mark tasks across projects, for example “phone” or “10 minutes”.',
  edit_name: 'Edit {name}', broken: 'The query of this filter is not valid', filter_delete: 'Delete filter', filter_delete_title: 'Delete the filter “{name}”?', filter_delete_text: 'Its tasks are not affected.', filter_delete_team: 'It disappears for everyone in the team. Tasks are not affected.', filter_duplicate: 'Duplicate', copy_of: 'Copy of {name}',
  label_delete: 'Delete label', label_delete_title: 'Delete the label “{name}”?', labels_delete_title: 'Delete {n} labels?', labels_deleted: ['Label deleted', '{n} labels deleted'], label_delete_text: ['It is removed from {n} open task.', 'It is removed from {n} open tasks, also in shared projects.'], label_to_shared: 'Turn into shared label', label_to_shared_done: '“{name}” is a shared label now', label_to_personal: 'Add to my labels', label_to_personal_done: '“{name}” is one of your labels now',
  rename: 'Rename', rename_shared: 'Rename shared label', rename_shared_hint: ['Changes {n} open task for all members of its project.', 'Changes {n} open tasks for all members of their projects.'],
  label_name: 'Label name', label_exists: 'You already have a label with this name.', favorite: 'Add to favourites', too_long: 'At most {n} characters.',

  // filter dialog
  filter_name: 'Filter name', query: 'Query', filter_place: 'Visible to', filter_me: 'Only me', filter_team: 'Everyone in {name}', description: 'Description', description_hint: 'Appears above the results.', filter_added: 'Filter created', name_missing: 'Enter a name.',
  err_token: 'Not understood from character {n}: “{token}”', err_missing: 'Something is missing at character {n}', err_bracket: 'Check the bracket at character {n}: its partner or an operator before it is missing.', err_goto: 'Go to this place',
  results: ['{n} task found', '{n} tasks found'], results_list: ['“{title}”: {n} task', '“{title}”: {n} tasks'], more: 'and {n} more', examples: 'Examples', help: 'How queries work',
  ai_label: 'Describe in words', ai_placeholder: 'Urgent tasks for work this week', ai_run: 'Create query', ai_hint: 'The text and the names of your projects and labels go to the AI service of this server.', error_ai_failed: 'This cannot be expressed as a query. Try other words.', error_ai_unavailable: 'The AI service cannot be reached.',

  // quick find
  find: 'Search and commands', find_placeholder: 'Search or enter a command…', group_link: 'From the clipboard', group_views: 'Views', group_projects: 'Projects', group_sections: 'Sections', group_labels: 'Labels', group_filters: 'Filters', group_folders: 'Folders', group_tasks: 'Tasks', group_commands: 'Commands', group_recent: 'Recently viewed', group_searches: 'Recent searches', group_more: 'More',
  open_link: 'Open link', everywhere: 'Search everywhere for “{q}”', no_command: 'This command is not available here.', hint_move: 'move', hint_open: 'open', hint_close: 'close', found: ['{n} result', '{n} results'], sync_done: 'Synchronised',

  // search page
  search_label: 'Search tasks, projects, comments and more', search_placeholder: 'Words or a filter query', clear: 'Clear', recent: 'Recent searches', recent_remove: 'Remove “{q}”', recent_clear: 'Clear all', start: 'Find anything', start_text: 'Enter words, or a filter query such as “today & p1”.',
  nothing: 'Nothing found for “{q}”', nothing_text: 'Projects in the archive are not searched.', group_query: 'Filter: {title}', group_descriptions: 'In descriptions', group_comments: 'Comments', group_completed: 'Completed tasks', show_all: 'Show all {n}', save_filter: 'Save as filter', completed_search: 'Search completed tasks', completed_none: 'No completed tasks found.', project_comment: 'Project comment',
}, {
  my_filters: 'Meine Filter', team_filters: 'Filter von {name}', labels: 'Labels', shared_labels: 'Geteilte Labels', shared_hint: 'Diese Labels kommen mit Aufgaben aus geteilten Projekten. Es gibt sie, solange eine offene Aufgabe sie verwendet.',
  filter_add: 'Neuer Filter', filter_edit: 'Filter bearbeiten', label_add: 'Neues Label', label_edit: 'Label bearbeiten', no_filters: 'Ein Filter sammelt Aufgaben aus allen Projekten, zum Beispiel „heute & p1“.', no_team_filters: 'Noch keine Filter. Alle im Team sehen dieselbe Abfrage, aber nur Aufgaben aus ihren eigenen Projekten.', no_labels: 'Labels kennzeichnen Aufgaben über Projekte hinweg, zum Beispiel „Telefon“ oder „10 Minuten“.',
  edit_name: '{name} bearbeiten', broken: 'Die Abfrage dieses Filters ist ungültig', filter_delete: 'Filter löschen', filter_delete_title: 'Filter „{name}“ löschen?', filter_delete_text: 'Seine Aufgaben bleiben unverändert.', filter_delete_team: 'Er verschwindet für alle im Team. Aufgaben bleiben unverändert.', filter_duplicate: 'Duplizieren', copy_of: 'Kopie von {name}',
  label_delete: 'Label löschen', label_delete_title: 'Label „{name}“ löschen?', labels_delete_title: '{n} Labels löschen?', labels_deleted: ['Label gelöscht', '{n} Labels gelöscht'], label_delete_text: ['Es wird von {n} offenen Aufgabe entfernt.', 'Es wird von {n} offenen Aufgaben entfernt, auch in geteilten Projekten.'], label_to_shared: 'In geteiltes Label umwandeln', label_to_shared_done: '„{name}“ ist jetzt ein geteiltes Label', label_to_personal: 'Zu meinen Labels hinzufügen', label_to_personal_done: '„{name}“ gehört jetzt zu deinen Labels',
  rename: 'Umbenennen', rename_shared: 'Geteiltes Label umbenennen', rename_shared_hint: ['Ändert {n} offene Aufgabe für alle Mitglieder ihres Projekts.', 'Ändert {n} offene Aufgaben für alle Mitglieder ihrer Projekte.'],
  label_name: 'Labelname', label_exists: 'Du hast schon ein Label mit diesem Namen.', favorite: 'Zu Favoriten hinzufügen', too_long: 'Höchstens {n} Zeichen.',

  filter_name: 'Filtername', query: 'Abfrage', filter_place: 'Sichtbar für', filter_me: 'Nur mich', filter_team: 'Alle in {name}', description: 'Beschreibung', description_hint: 'Steht über den Ergebnissen.', filter_added: 'Filter angelegt', name_missing: 'Gib einen Namen ein.',
  err_token: 'Ab Zeichen {n} nicht verstanden: „{token}“', err_missing: 'Bei Zeichen {n} fehlt etwas', err_bracket: 'Prüfe die Klammer bei Zeichen {n}: Ihr Gegenstück oder ein Operator davor fehlt.', err_goto: 'Zu dieser Stelle',
  results: ['{n} Aufgabe gefunden', '{n} Aufgaben gefunden'], results_list: ['„{title}“: {n} Aufgabe', '„{title}“: {n} Aufgaben'], more: 'und {n} weitere', examples: 'Beispiele', help: 'So funktionieren Abfragen',
  ai_label: 'Mit Worten beschreiben', ai_placeholder: 'Dringende Aufgaben für die Arbeit in dieser Woche', ai_run: 'Abfrage erstellen', ai_hint: 'Der Text und die Namen deiner Projekte und Labels gehen an den KI-Dienst dieses Servers.', error_ai_failed: 'Das lässt sich nicht als Abfrage ausdrücken. Versuche es mit anderen Worten.', error_ai_unavailable: 'Der KI-Dienst ist nicht erreichbar.',

  find: 'Suche und Befehle', find_placeholder: 'Suchen oder Befehl eingeben …', group_link: 'Aus der Zwischenablage', group_views: 'Ansichten', group_projects: 'Projekte', group_sections: 'Abschnitte', group_labels: 'Labels', group_filters: 'Filter', group_folders: 'Ordner', group_tasks: 'Aufgaben', group_commands: 'Befehle', group_recent: 'Zuletzt angesehen', group_searches: 'Letzte Suchen', group_more: 'Mehr',
  open_link: 'Link öffnen', everywhere: 'Überall nach „{q}“ suchen', no_command: 'Dieser Befehl ist hier nicht verfügbar.', hint_move: 'bewegen', hint_open: 'öffnen', hint_close: 'schließen', found: ['{n} Treffer', '{n} Treffer'], sync_done: 'Synchronisiert',

  search_label: 'Aufgaben, Projekte, Kommentare und mehr durchsuchen', search_placeholder: 'Wörter oder eine Filterabfrage', clear: 'Leeren', recent: 'Letzte Suchen', recent_remove: '„{q}“ entfernen', recent_clear: 'Alle löschen', start: 'Alles finden', start_text: 'Gib Wörter ein oder eine Filterabfrage wie „heute & p1“.',
  nothing: 'Nichts gefunden für „{q}“', nothing_text: 'Archivierte Projekte werden nicht durchsucht.', group_query: 'Filter: {title}', group_descriptions: 'In Beschreibungen', group_comments: 'Kommentare', group_completed: 'Erledigte Aufgaben', show_all: 'Alle {n} anzeigen', save_filter: 'Als Filter speichern', completed_search: 'Erledigte Aufgaben durchsuchen', completed_none: 'Keine erledigten Aufgaben gefunden.', project_comment: 'Projektkommentar',
});

type Rows = [query: string, meaning: string][];
/** Each query is checked by a test: it must be valid in its language. */
export const FILTER_EXAMPLES: Record<Lang, Rows> = {
  en: [
    ['today | overdue', 'due today or late'], ['7 days & p1', 'urgent in the next 7 days'], ['no date & !subtask', 'main tasks without a date'], ['@phone & no time', 'calls without a time'],
    ['assigned to: me & shared', 'my tasks in shared projects'], ['deadline before: in 14 days', 'deadline in two weeks'], ['created before: -30 days & no date', 'forgotten for a month'], ['p1 & overdue, today', 'two lists, one below the other'],
  ],
  de: [
    ['heute | überfällig', 'heute fällig oder verspätet'], ['7 Tage & p1', 'dringend in den nächsten 7 Tagen'], ['kein Datum & !Unteraufgabe', 'Hauptaufgaben ohne Datum'], ['@Telefon & keine Zeit', 'Anrufe ohne Uhrzeit'],
    ['zugewiesen an: mich & geteilt', 'meine Aufgaben in geteilten Projekten'], ['Deadline vor: in 14 Tagen', 'Frist in zwei Wochen'], ['erstellt vor: -30 Tage & kein Datum', 'seit einem Monat vergessen'], ['p1 & überfällig, heute', 'zwei Listen untereinander'],
  ],
};
export const FILTER_HELP: Record<Lang, { title: string; rows: Rows }[]> = {
  en: [
    { title: 'Combine', rows: [['today & p1', 'both'], ['p1 | p2', 'one of them'], ['!recurring', 'not'], ['(today | overdue) & @work', 'brackets first'], ['today, tomorrow', 'separate lists']] },
    { title: 'Places and labels', rows: [['#Work', 'project'], ['##Work', 'project with sub-projects, or a folder'], ['/Meetings', 'section'], ['workspace: My team', 'team'], ['@phone', 'label'], ['@home*', 'names that start with “home”'], ['#One \\& Two', '\\ before special characters']] },
    { title: 'Date and deadline', rows: [['today', 'date, or the deadline if there is no date'], ['date: tomorrow', 'only the date'], ['deadline: friday', 'only the deadline'], ['date before: next week', 'earlier, overdue included'], ['date after: May 5', 'later'], ['next 5 days', 'today and the 4 days after it'], ['no date', 'also “no time”, “no deadline”'], ['overdue', 'late']] },
    { title: 'Text, people and more', rows: [['search: send mail', 'all words in name or description'], ['assigned to: me', 'also a name, an address or “others”'], ['!assigned', 'nobody is responsible'], ['added by: me', 'who created it'], ['created: today', 'also “created before:” and “created after:”'], ['subtask', 'sub-tasks'], ['shared', 'in shared projects'], ['all', 'every open task']] },
  ],
  de: [
    { title: 'Verknüpfen', rows: [['heute & p1', 'beides'], ['p1 | p2', 'eines davon'], ['!wiederkehrend', 'nicht'], ['(heute | überfällig) & @Arbeit', 'Klammern zuerst'], ['heute, morgen', 'getrennte Listen']] },
    { title: 'Orte und Labels', rows: [['#Arbeit', 'Projekt'], ['##Arbeit', 'Projekt mit Unterprojekten oder ein Ordner'], ['/Besprechungen', 'Abschnitt'], ['Workspace: Mein Team', 'Team'], ['@Telefon', 'Label'], ['@Haus*', 'Namen, die mit „Haus“ beginnen'], ['#Eins \\& Zwei', '\\ vor Sonderzeichen']] },
    { title: 'Datum und Frist', rows: [['heute', 'Datum, ohne Datum die Frist'], ['Datum: morgen', 'nur das Datum'], ['Deadline: Freitag', 'nur die Frist'], ['Datum vor: nächste Woche', 'früher, auch überfällige'], ['Datum nach: 5. Mai', 'später'], ['nächste 5 Tage', 'heute und die 4 Tage danach'], ['kein Datum', 'auch „keine Zeit“, „keine Deadline“'], ['überfällig', 'verspätet']] },
    { title: 'Text, Personen und mehr', rows: [['Suche: Mail schicken', 'alle Wörter in Name oder Beschreibung'], ['zugewiesen an: mich', 'auch ein Name, eine Adresse oder „andere“'], ['!zugewiesen', 'niemand ist zuständig'], ['hinzugefügt von: mir', 'wer sie angelegt hat'], ['erstellt: heute', 'auch „erstellt vor:“ und „erstellt nach:“'], ['Unteraufgabe', 'Unteraufgaben'], ['geteilt', 'in geteilten Projekten'], ['alle', 'jede offene Aufgabe']] },
  ],
};
