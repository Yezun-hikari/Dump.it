import { define } from './define.ts';

export default define({
  calendar: 'Calendar', mode: 'Calendar view', agenda: 'Agenda', day: 'Day', three_days: '3 days', week: 'Week', month: 'Month',
  today: 'Today', previous: 'Earlier', next: 'Later', all_day: 'All day', more: '+{n} more', open_day: 'Open {day}',
  tasks_on: ['{day}, {n} entry', '{day}, {n} entries'],
  add: 'Add task on {day}', new_task: 'New task', nothing: 'Nothing planned',
  deadline: 'Deadline', done: 'Completed', future: 'Future occurrence', overdue: 'Overdue', recurring: 'Recurring', priority: 'Priority {n}', selected: 'Selected',
  no_date: 'No date', no_date_empty: 'Every task has a date.', no_date_hint: 'Drag tasks into the calendar to schedule them, or drop one here to remove its date.',
  plan: 'Plan', plan_empty: 'Nothing left to plan.', plan_hint: 'Drag tasks into the calendar to schedule them.', plan_filter: 'Show', plan_all: 'All tasks',
  plan_all_day: 'Without a time', plan_timed: 'With a time', plan_deadline: 'Deadline soon', panel_close: 'Close side panel',
  moved: ['Task moved to {place}', '{n} tasks moved to {place}'], unscheduled: ['Date removed', 'Date removed from {n} tasks'], resized: 'Duration changed',
  to_project: ['Task moved to {place}', '{n} tasks moved to {place}'], labelled: ['Label {place} added', 'Label {place} added to {n} tasks'],
  minutes: '{n} min', hours: '{n} h', event: 'Event', event_link: 'Open link', event_calendar: 'Calendar: {name}',
}, {
  calendar: 'Kalender', mode: 'Kalenderansicht', agenda: 'Agenda', day: 'Tag', three_days: '3 Tage', week: 'Woche', month: 'Monat',
  today: 'Heute', previous: 'Früher', next: 'Später', all_day: 'Ganztägig', more: '+{n} weitere', open_day: '{day} öffnen',
  tasks_on: ['{day}, {n} Eintrag', '{day}, {n} Einträge'],
  add: 'Aufgabe am {day} hinzufügen', new_task: 'Neue Aufgabe', nothing: 'Nichts geplant',
  deadline: 'Frist', done: 'Erledigt', future: 'Künftige Wiederholung', overdue: 'Überfällig', recurring: 'Wiederkehrend', priority: 'Priorität {n}', selected: 'Ausgewählt',
  no_date: 'Ohne Datum', no_date_empty: 'Jede Aufgabe hat ein Datum.', no_date_hint: 'Ziehe Aufgaben in den Kalender, um sie zu planen, oder lege eine hier ab, um ihr Datum zu entfernen.',
  plan: 'Planen', plan_empty: 'Nichts mehr zu planen.', plan_hint: 'Ziehe Aufgaben in den Kalender, um sie zu planen.', plan_filter: 'Anzeigen', plan_all: 'Alle Aufgaben',
  plan_all_day: 'Ohne Uhrzeit', plan_timed: 'Mit Uhrzeit', plan_deadline: 'Frist läuft bald ab', panel_close: 'Seitenleiste schließen',
  moved: ['Aufgabe verschoben: {place}', '{n} Aufgaben verschoben: {place}'], unscheduled: ['Datum entfernt', 'Datum von {n} Aufgaben entfernt'], resized: 'Dauer geändert',
  to_project: ['Aufgabe verschoben: {place}', '{n} Aufgaben verschoben: {place}'], labelled: ['Label {place} hinzugefügt', 'Label {place} zu {n} Aufgaben hinzugefügt'],
  minutes: '{n} Min.', hours: '{n} Std.', event: 'Termin', event_link: 'Link öffnen', event_calendar: 'Kalender: {name}',
});
