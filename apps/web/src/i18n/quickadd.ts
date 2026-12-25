import { define } from './define.ts';

export default define({
  title: 'Add task', edit_title: 'Edit task', content: 'Task name', content_placeholder: 'Task name, e.g. “Call Mum tomorrow 5pm #Home”', description: 'Description', description_add: 'Add a description',
  add: 'Add task', add_many: ['Add {n} task', 'Add {n} tasks'], save: 'Save', added: 'Added to {project}', open: 'Open',
  hint: 'Enter saves, Ctrl+Enter saves and stays open', more: 'More attributes', too_long: 'The name can have at most {n} characters.',
  recognized: 'Recognised: {list}', suggestions: ['{n} suggestion. Choose with the arrow keys and Enter.', '{n} suggestions. Choose with the arrow keys and Enter.'],
  token_hint: 'Click a highlighted word, or press Backspace right behind it, to turn it into plain text.',
  draft_restored: 'Your last draft is back.', draft_discard: 'Discard draft', draft_kept: 'Draft kept',
  paste_title: ['Add {n} task?', 'Add {n} tasks?'], paste_text: 'Every line becomes its own task. Date, priority, labels and project apply to all of them, attachments do not.', paste_one: 'One task', paste_many: ['{n} task', '{n} tasks'],

  date: 'Date', deadline: 'Deadline', priority: 'Priority', assignee: 'Assignee', reminders: 'Reminders', labels: 'Labels', location: 'Location', attachment: 'Attachment', duration: 'Duration',
  project: 'Project', p: 'Priority {n}', p_none: 'No priority', p_short: 'P{n}', reminder_count: ['{n} reminder', '{n} reminders'], label_count: ['{n} label', '{n} labels'],

  date_text: 'Type a date', date_placeholder: 'Type a date, e.g. “every Mon 9am”', date_unknown: 'Not recognised as a date', date_apply: 'Use “{date}”',
  today: 'Today', tomorrow: 'Tomorrow', weekend: 'Weekend', next_week: 'Next week', next_month: 'Next month', no_date: 'No date',
  after_days: 'Three days after the date', after_week: 'A week after the date', after_month: 'A month after the date', no_deadline: 'No deadline', deadline_text: 'Type a deadline', deadline_placeholder: 'Type a deadline, e.g. “30 March”',
  month_previous: 'Previous month', month_next: 'Next month', month_today: 'Back to today', calendar: 'Calendar', day_load: ['{day}, {n} task', '{day}, {n} tasks'],
  time: 'Time', time_clear: 'Remove time', no_duration: 'No duration', minutes: '{n} min', hours: '{n} h', days: ['{n} day', '{n} days'],
  zone: 'Time zone', zone_floating: 'Same clock time everywhere', zone_fixed: 'Fixed: {zone}',
  repeat: 'Repeat', repeat_none: 'Does not repeat', repeat_custom: 'Custom…', repeat_keep: 'Repeats: {rule}',
  repeat_title: 'Repeat', repeat_every: 'Every', repeat_unit: 'Unit', unit_day: ['day', 'days'], unit_workday: ['workday', 'workdays'], unit_week: ['week', 'weeks'], unit_month: ['month', 'months'], unit_year: ['year', 'years'],
  repeat_on: 'On', repeat_base: 'Counted from', base_scheduled: 'the planned date', base_completion: 'the day of completion', repeat_end: 'Ends', end_never: 'Never', end_date: 'On a date', end_on: 'Last possible day', repeat_next: 'Next dates: {dates}', repeat_invalid: 'There is no date for this rule.',

  search_label: 'Search or create a label', search_project: 'Search projects', search_person: 'Search people', nothing_found: 'Nothing found', unassigned: 'Not assigned', me: '{name} (me)',
  member_add: 'From the team, will be added to the project', member_no_right: 'Not in the project. Only its admins can add people.', member_added: '{name} added to {project}', invite: 'Invite people…',
  create_label: 'Create label “{name}”', create_project: 'Create project “{name}”', create_section: 'Create section “{name}”', done: 'Done',

  reminder_none: 'No reminders yet', reminder_remove: 'Remove reminder: {name}', reminder_kind: 'Kind of reminder', kind_before: 'Before', kind_at: 'Date and time', kind_place: 'Place',
  reminder_before: 'How long before', at_time: 'At the time of the task', before_minutes: ['{n} minute before', '{n} minutes before'], before_hours: ['{n} hour before', '{n} hours before'], before_days: ['{n} day before', '{n} days before'], before_weeks: ['{n} week before', '{n} weeks before'],
  reminder_needs_time: 'Give the task a time to be reminded before it.', reminder_text: 'When', reminder_placeholder: 'e.g. “tomorrow 9am” or “every Mon 8am”', reminder_unknown: 'Not recognised as a time',
  urgent: 'Urgent', urgent_hint: 'Rings like an alarm on the device chosen for it in the settings.', recipient: 'Remind', recipient_hint: 'Only the person who is reminded sees this reminder afterwards.', reminder_for: 'for {name}', reminder_add: 'Add reminder',
  place_name: 'Name of the place', place_position: 'Coordinates', place_hint: 'Copy the coordinates from any map, e.g. “52.52, 13.405”.', place_no_search: 'For your privacy there is no address search, because that would send the address to another service.', place_invalid: 'Please enter latitude and longitude.',
  address: 'Address', address_search: 'Search address', address_hint: 'The address is sent to the search service that the admin of this server has chosen.',
  place_current: 'Use current position', place_failed: 'The position could not be determined.', place_insecure: 'Browsers only tell the position over HTTPS.', place_trigger: 'When', place_enter: 'On arrival', place_leave: 'On leaving', place_radius: 'Radius in metres', place_known: 'Earlier places', place_android: 'Reminders at a place ring in the Android app.', arriving: 'On arrival: {place}', leaving: 'On leaving: {place}',

  attach: 'Attach a file', photo: 'Take a photo', upload_running: '{name}, {percent} % uploaded', upload_failed: '{name} could not be uploaded.', upload_remove: 'Remove {name}', upload_wait: 'Please wait until the files are uploaded.',

  dictate: 'Dictate', dictate_stop: 'Stop dictation', dictate_hint: 'Your browser turns speech into text. Depending on the browser it sends the recording to its manufacturer.', dictate_failed: 'Dictation does not work here.', voice_unavailable: 'Voice input is not available on this server or in this browser.',
  ramble: 'Speak tasks', ramble_text: 'Just talk. Tasks appear below while you speak and are only saved when you confirm.', ramble_start: 'Start recording', ramble_stop: 'Stop recording', ramble_listening: 'Listening…', ramble_working: 'Working on it…', ramble_transcript: 'Heard so far',
  extract: 'Extract tasks…', extract_title: 'Extract tasks', extract_text: 'Text', extract_text_placeholder: 'Paste a mail, minutes or notes', extract_file: 'Or choose an image, a PDF or a text file', extract_instructions: 'Instructions (optional)', extract_instructions_placeholder: 'e.g. “Only my own tasks”', extract_run: 'Find tasks', extract_none: 'No tasks found.',
  drafts: 'Found tasks', draft_remove: 'Remove “{name}”', unresolved: 'Not matched: {list}', back: 'Back to the form',
  error_ai_unavailable: 'The AI service does not answer. Try again in a moment.', error_ai_failed: 'The AI service gave no usable answer.', error_unsupported: 'This kind of file cannot be read.', error_limit: 'The file is too large.',
  mic_insecure: 'Browsers only allow recording over HTTPS. Open the app with an https address.', mic_unsupported: 'This browser cannot record sound.', mic_denied: 'The microphone is blocked. Allow it in the settings of the browser.',
}, {
  title: 'Aufgabe hinzufügen', edit_title: 'Aufgabe bearbeiten', content: 'Aufgabenname', content_placeholder: 'Aufgabe, z. B. „Mama anrufen morgen 17 Uhr #Privat“', description: 'Beschreibung', description_add: 'Beschreibung hinzufügen',
  add: 'Hinzufügen', add_many: ['{n} Aufgabe hinzufügen', '{n} Aufgaben hinzufügen'], save: 'Speichern', added: 'Zu {project} hinzugefügt', open: 'Öffnen',
  hint: 'Eingabe speichert, Strg+Eingabe speichert und lässt das Fenster offen', more: 'Weitere Angaben', too_long: 'Der Name darf höchstens {n} Zeichen haben.',
  recognized: 'Erkannt: {list}', suggestions: ['{n} Vorschlag. Mit Pfeiltasten und Eingabe wählen.', '{n} Vorschläge. Mit Pfeiltasten und Eingabe wählen.'],
  token_hint: 'Ein Klick auf ein markiertes Wort oder die Rücktaste direkt dahinter macht daraus normalen Text.',
  draft_restored: 'Dein letzter Entwurf ist wieder da.', draft_discard: 'Entwurf verwerfen', draft_kept: 'Entwurf behalten',
  paste_title: ['{n} Aufgabe hinzufügen?', '{n} Aufgaben hinzufügen?'], paste_text: 'Aus jeder Zeile wird eine eigene Aufgabe. Datum, Priorität, Labels und Projekt gelten für alle, Anhänge nicht.', paste_one: 'Eine Aufgabe', paste_many: ['{n} Aufgabe', '{n} Aufgaben'],

  date: 'Datum', deadline: 'Frist', priority: 'Priorität', assignee: 'Zuständig', reminders: 'Erinnerungen', labels: 'Labels', location: 'Ort', attachment: 'Anhang', duration: 'Dauer',
  project: 'Projekt', p: 'Priorität {n}', p_none: 'Keine Priorität', p_short: 'P{n}', reminder_count: ['{n} Erinnerung', '{n} Erinnerungen'], label_count: ['{n} Label', '{n} Labels'],

  date_text: 'Datum eintippen', date_placeholder: 'Datum eintippen, z. B. „jeden Mo 9 Uhr“', date_unknown: 'Nicht als Datum erkannt', date_apply: '„{date}“ übernehmen',
  today: 'Heute', tomorrow: 'Morgen', weekend: 'Wochenende', next_week: 'Nächste Woche', next_month: 'Nächster Monat', no_date: 'Kein Datum',
  after_days: 'Drei Tage nach dem Datum', after_week: 'Eine Woche nach dem Datum', after_month: 'Einen Monat nach dem Datum', no_deadline: 'Keine Frist', deadline_text: 'Frist eintippen', deadline_placeholder: 'Frist eintippen, z. B. „30. März“',
  month_previous: 'Voriger Monat', month_next: 'Nächster Monat', month_today: 'Zurück zu heute', calendar: 'Kalender', day_load: ['{day}, {n} Aufgabe', '{day}, {n} Aufgaben'],
  time: 'Uhrzeit', time_clear: 'Uhrzeit entfernen', no_duration: 'Keine Dauer', minutes: '{n} min', hours: '{n} Std.', days: ['{n} Tag', '{n} Tage'],
  zone: 'Zeitzone', zone_floating: 'Überall gleiche Uhrzeit', zone_fixed: 'Fest: {zone}',
  repeat: 'Wiederholen', repeat_none: 'Einmalig', repeat_custom: 'Benutzerdefiniert …', repeat_keep: 'Wiederholt: {rule}',
  repeat_title: 'Wiederholen', repeat_every: 'Alle', repeat_unit: 'Einheit', unit_day: ['Tag', 'Tage'], unit_workday: ['Werktag', 'Werktage'], unit_week: ['Woche', 'Wochen'], unit_month: ['Monat', 'Monate'], unit_year: ['Jahr', 'Jahre'],
  repeat_on: 'Am', repeat_base: 'Gerechnet ab', base_scheduled: 'dem geplanten Datum', base_completion: 'dem Tag der Erledigung', repeat_end: 'Endet', end_never: 'Nie', end_date: 'An einem Datum', end_on: 'Letzter möglicher Tag', repeat_next: 'Nächste Termine: {dates}', repeat_invalid: 'Für diese Regel gibt es keinen Termin.',

  search_label: 'Label suchen oder anlegen', search_project: 'Projekt suchen', search_person: 'Person suchen', nothing_found: 'Nichts gefunden', unassigned: 'Nicht zugewiesen', me: '{name} (ich)',
  member_add: 'Aus dem Team, kommt dann ins Projekt', member_no_right: 'Nicht im Projekt. Nur Admins des Projekts können Personen hinzufügen.', member_added: '{name} zu {project} hinzugefügt', invite: 'Personen einladen…',
  create_label: 'Label „{name}“ anlegen', create_project: 'Projekt „{name}“ anlegen', create_section: 'Abschnitt „{name}“ anlegen', done: 'Fertig',

  reminder_none: 'Noch keine Erinnerungen', reminder_remove: 'Erinnerung entfernen: {name}', reminder_kind: 'Art der Erinnerung', kind_before: 'Vorher', kind_at: 'Zeitpunkt', kind_place: 'Ort',
  reminder_before: 'Wie lange vorher', at_time: 'Zur Uhrzeit der Aufgabe', before_minutes: ['{n} Minute vorher', '{n} Minuten vorher'], before_hours: ['{n} Stunde vorher', '{n} Stunden vorher'], before_days: ['{n} Tag vorher', '{n} Tage vorher'], before_weeks: ['{n} Woche vorher', '{n} Wochen vorher'],
  reminder_needs_time: 'Gib der Aufgabe eine Uhrzeit, um vorher erinnert zu werden.', reminder_text: 'Wann', reminder_placeholder: 'z. B. „morgen 9 Uhr“ oder „jeden Mo 8 Uhr“', reminder_unknown: 'Nicht als Zeitpunkt erkannt',
  urgent: 'Dringend', urgent_hint: 'Klingelt wie ein Wecker auf dem Gerät, das in den Einstellungen dafür gewählt ist.', recipient: 'Erinnern', recipient_hint: 'Nur wer erinnert wird, sieht diese Erinnerung danach.', reminder_for: 'für {name}', reminder_add: 'Erinnerung hinzufügen',
  place_name: 'Name des Ortes', place_position: 'Koordinaten', place_hint: 'Koordinaten aus einer beliebigen Karte kopieren, z. B. „52.52, 13.405“.', place_no_search: 'Aus Datenschutzgründen gibt es keine Adresssuche, denn sie würde die Adresse an einen anderen Dienst senden.', place_invalid: 'Bitte Breite und Länge eingeben.',
  address: 'Adresse', address_search: 'Adresse suchen', address_hint: 'Die Adresse geht an den Suchdienst, den der Admin dieses Servers eingestellt hat.',
  place_current: 'Aktuelle Position verwenden', place_failed: 'Die Position ließ sich nicht bestimmen.', place_insecure: 'Browser verraten die Position nur über HTTPS.', place_trigger: 'Wann', place_enter: 'Beim Ankommen', place_leave: 'Beim Verlassen', place_radius: 'Umkreis in Metern', place_known: 'Frühere Orte', place_android: 'Erinnerungen an einem Ort klingeln in der Android-App.', arriving: 'Beim Ankommen: {place}', leaving: 'Beim Verlassen: {place}',

  attach: 'Datei anhängen', photo: 'Foto aufnehmen', upload_running: '{name}, {percent} % hochgeladen', upload_failed: '{name} ließ sich nicht hochladen.', upload_remove: '{name} entfernen', upload_wait: 'Bitte warte, bis die Dateien hochgeladen sind.',

  dictate: 'Diktieren', dictate_stop: 'Diktat beenden', dictate_hint: 'Dein Browser wandelt Sprache in Text um. Je nach Browser sendet er die Aufnahme an seinen Hersteller.', dictate_failed: 'Diktieren funktioniert hier nicht.', voice_unavailable: 'Spracheingabe ist auf diesem Server oder in diesem Browser nicht verfügbar.',
  ramble: 'Aufgaben einsprechen', ramble_text: 'Sprich einfach drauflos. Die Aufgaben erscheinen unten, während du redest, und werden erst gespeichert, wenn du zustimmst.', ramble_start: 'Aufnahme starten', ramble_stop: 'Aufnahme beenden', ramble_listening: 'Ich höre zu …', ramble_working: 'Wird ausgewertet …', ramble_transcript: 'Bisher gehört',
  extract: 'Aufgaben extrahieren …', extract_title: 'Aufgaben extrahieren', extract_text: 'Text', extract_text_placeholder: 'Mail, Protokoll oder Notizen einfügen', extract_file: 'Oder ein Bild, PDF oder eine Textdatei wählen', extract_instructions: 'Hinweise (optional)', extract_instructions_placeholder: 'z. B. „Nur meine eigenen Aufgaben“', extract_run: 'Aufgaben finden', extract_none: 'Keine Aufgaben gefunden.',
  drafts: 'Gefundene Aufgaben', draft_remove: '„{name}“ entfernen', unresolved: 'Nicht zugeordnet: {list}', back: 'Zurück zum Formular',
  error_ai_unavailable: 'Der KI-Dienst antwortet nicht. Versuch es gleich noch einmal.', error_ai_failed: 'Der KI-Dienst hat keine brauchbare Antwort geliefert.', error_unsupported: 'Diese Art von Datei lässt sich nicht lesen.', error_limit: 'Die Datei ist zu groß.',
  mic_insecure: 'Browser erlauben Aufnahmen nur über HTTPS. Öffne die App über eine https-Adresse.', mic_unsupported: 'Dieser Browser kann keinen Ton aufnehmen.', mic_denied: 'Das Mikrofon ist gesperrt. Erlaube es in den Einstellungen des Browsers.',
});
