import { define } from './define.ts';

export default define({
  skip_to_content: 'Skip to content', navigation: 'Navigation', main_menu: 'Account menu', sidebar_hide: 'Hide sidebar', sidebar_show: 'Show sidebar', sidebar_resize: 'Sidebar width',
  add_task: 'Add task', search: 'Search', favorites: 'Favourites', my_projects: 'My projects', browse: 'Browse', more_views: 'More', section_toggle: 'Show or hide {name}',
  open_tasks: ['{n} open task', '{n} open tasks'],
  expand: 'Show sub-projects', collapse: 'Hide sub-projects', folder_expand: 'Open folder', folder_collapse: 'Close folder',
  customize_tabs: 'Customise tabs', tab_missing: 'No longer available',

  settings: 'Settings', theme: 'Theme', activity: 'Activity', productivity: 'Productivity', print: 'Print', shortcuts: 'Keyboard shortcuts', sync_now: 'Synchronise now', logout: 'Log out', about: 'Version {version}',
  synced_at: 'Last synchronised at {time}', not_synced: 'Not synchronised yet', syncing: 'Synchronising…',
  logout_title: 'Discard unsent changes?', logout_text: ['{n} change has not reached the server yet. It is lost when you log out.', '{n} changes have not reached the server yet. They are lost when you log out.'],
  logout_discard: 'Discard and log out',

  demo: 'Demo with sample data. Everything stays in this browser tab and starts again when you reload.', demo_install: 'Install your own server',
  offline: 'You are offline. Changes are kept and sent later.', offline_pending: ['Offline. {n} change waits to be sent.', 'Offline. {n} changes wait to be sent.'],
  sync_error: 'Synchronisation failed. Trying again soon.', sync_failed: ['{n} change was not accepted', '{n} changes were not accepted'], sync_details: 'Details',
  sync_failed_title: 'Changes that were not accepted', sync_failed_text: 'The server did not accept these changes and they have been reverted here. Copy what you still need.', sync_copy: 'Copy all', sync_discard: 'Discard list',
  update_ready: 'A new version is ready.', update_reload: 'Reload',
  quick_add_login: 'Log in to Dump.it first. Then you can add tasks here.', open_app: 'Open Dump.it',
  first_sync: 'Loading your data…', first_sync_failed: 'Your data could not be loaded.',
  error_title: 'This part could not be displayed', error_text: 'Your data is safe. Try again or reload the app.', error_reload: 'Reload app',

  project_add: 'New project', project_edit: 'Edit project', project_name: 'Project name', project_description: 'Description', project_parent: 'Parent project', project_no_parent: 'None',
  project_favorite: 'Add to favourites', project_unfavorite: 'Remove from favourites', project_layout: 'Layout', project_sub: 'Add sub-project', project_workspace: 'Place',
  layout_list: 'List', layout_board: 'Board', layout_table: 'Table', layout_calendar: 'Calendar', project_folder: 'Folder', personal: 'Personal',
  project_many: ['Creates {n} project', 'Creates {n} projects, one per line'], icon_search: 'Search icons', icon_none: 'No icon',
  project_duplicate: 'Duplicate', project_duplicated: 'Project duplicated', project_share: 'Share', project_link: 'Copy link', project_archive: 'Archive', project_leave: 'Leave', project_delete: 'Delete',
  project_window: 'Open in new window', project_template: 'Save as template', project_import: 'Import from CSV', project_export: 'Export as CSV', project_move: 'Move to a team', project_activity: 'Activity',
  project_added: 'Project created', project_archived: 'Project archived', project_moved: 'Project moved',
  project_archive_title: 'Archive “{name}”?', project_archive_text: 'It disappears from your lists together with its tasks. You can restore it at any time.', project_archive_subs: 'These sub-projects are archived too: {names}',
  project_delete_title: 'Delete “{name}”?', project_delete_text: 'All its tasks, sections and sub-projects are deleted for good. This cannot be undone.', project_leave_title: 'Leave “{name}”?', project_leave_text: 'You lose access until somebody invites you again.',
  link_copied: 'Link copied',

  folder_add: 'New folder', folder_edit: 'Rename folder', folder_name: 'Folder name', folder_delete: 'Delete folder', folder_delete_text: 'Its projects are kept and move one level up.', folder_delete_title: 'Delete the folder “{name}”?',
  workspace_add: 'New team', workspace_name: 'Team name', workspace_open: 'Team overview', workspace_no_projects: 'No projects yet',
  favorite_remove: 'Remove from favourites', filter_label_open: 'Open',

  drag_instructions: 'Press Shift and Space to pick up, move with the arrow keys, drop with Space or Enter, cancel with Escape.',
  drag_start: '{item} picked up.', drag_over: '{item} is now at {target}.', drag_none: '{item} is not over a target.', drag_end: '{item} dropped.', drag_cancel: 'Cancelled. {item} is back at its old place.', drag_level: 'Level {n}',
}, {
  skip_to_content: 'Zum Inhalt springen', navigation: 'Navigation', main_menu: 'Kontomenü', sidebar_hide: 'Seitenleiste ausblenden', sidebar_show: 'Seitenleiste einblenden', sidebar_resize: 'Breite der Seitenleiste',
  add_task: 'Aufgabe hinzufügen', search: 'Suchen', favorites: 'Favoriten', my_projects: 'Meine Projekte', browse: 'Übersicht', more_views: 'Mehr', section_toggle: '{name} ein- oder ausblenden',
  open_tasks: ['{n} offene Aufgabe', '{n} offene Aufgaben'],
  expand: 'Unterprojekte anzeigen', collapse: 'Unterprojekte ausblenden', folder_expand: 'Ordner öffnen', folder_collapse: 'Ordner schließen',
  customize_tabs: 'Tabs anpassen', tab_missing: 'Nicht mehr vorhanden',

  settings: 'Einstellungen', theme: 'Design', activity: 'Aktivität', productivity: 'Produktivität', print: 'Drucken', shortcuts: 'Tastenkürzel', sync_now: 'Jetzt synchronisieren', logout: 'Abmelden', about: 'Version {version}',
  synced_at: 'Zuletzt synchronisiert um {time}', not_synced: 'Noch nicht synchronisiert', syncing: 'Wird synchronisiert …',
  logout_title: 'Nicht gesendete Änderungen verwerfen?', logout_text: ['{n} Änderung ist noch nicht auf dem Server. Sie geht beim Abmelden verloren.', '{n} Änderungen sind noch nicht auf dem Server. Sie gehen beim Abmelden verloren.'],
  logout_discard: 'Verwerfen und abmelden',

  demo: 'Demo mit Beispieldaten. Alles bleibt in diesem Browser-Tab und beginnt beim Neuladen von vorn.', demo_install: 'Eigenen Server einrichten',
  offline: 'Du bist offline. Änderungen werden gespeichert und später gesendet.', offline_pending: ['Offline. {n} Änderung wartet auf das Senden.', 'Offline. {n} Änderungen warten auf das Senden.'],
  sync_error: 'Synchronisieren fehlgeschlagen. Neuer Versuch in Kürze.', sync_failed: ['{n} Änderung wurde nicht angenommen', '{n} Änderungen wurden nicht angenommen'], sync_details: 'Details',
  sync_failed_title: 'Nicht angenommene Änderungen', sync_failed_text: 'Der Server hat diese Änderungen nicht angenommen, sie wurden hier zurückgenommen. Kopiere, was du noch brauchst.', sync_copy: 'Alle kopieren', sync_discard: 'Liste verwerfen',
  update_ready: 'Eine neue Version ist bereit.', update_reload: 'Neu laden',
  quick_add_login: 'Melde dich zuerst bei Dump.it an. Danach kannst du hier Aufgaben hinzufügen.', open_app: 'Dump.it öffnen',
  first_sync: 'Deine Daten werden geladen …', first_sync_failed: 'Deine Daten konnten nicht geladen werden.',
  error_title: 'Dieser Bereich kann nicht angezeigt werden', error_text: 'Deine Daten sind sicher. Versuche es erneut oder lade die App neu.', error_reload: 'App neu laden',

  project_add: 'Neues Projekt', project_edit: 'Projekt bearbeiten', project_name: 'Projektname', project_description: 'Beschreibung', project_parent: 'Übergeordnetes Projekt', project_no_parent: 'Keines',
  project_favorite: 'Zu Favoriten hinzufügen', project_unfavorite: 'Aus Favoriten entfernen', project_layout: 'Layout', project_sub: 'Unterprojekt hinzufügen', project_workspace: 'Ort',
  layout_list: 'Liste', layout_board: 'Board', layout_table: 'Tabelle', layout_calendar: 'Kalender', project_folder: 'Ordner', personal: 'Persönlich',
  project_many: ['Legt {n} Projekt an', 'Legt {n} Projekte an, eines pro Zeile'], icon_search: 'Symbole suchen', icon_none: 'Kein Symbol',
  project_duplicate: 'Duplizieren', project_duplicated: 'Projekt dupliziert', project_share: 'Teilen', project_link: 'Link kopieren', project_archive: 'Archivieren', project_leave: 'Verlassen', project_delete: 'Löschen',
  project_window: 'In neuem Fenster öffnen', project_template: 'Als Vorlage speichern', project_import: 'Aus CSV importieren', project_export: 'Als CSV exportieren', project_move: 'In ein Team verschieben', project_activity: 'Aktivität',
  project_added: 'Projekt angelegt', project_archived: 'Projekt archiviert', project_moved: 'Projekt verschoben',
  project_archive_title: '„{name}“ archivieren?', project_archive_text: 'Es verschwindet mit seinen Aufgaben aus deinen Listen. Du kannst es jederzeit wiederherstellen.', project_archive_subs: 'Diese Unterprojekte werden mit archiviert: {names}',
  project_delete_title: '„{name}“ löschen?', project_delete_text: 'Alle Aufgaben, Abschnitte und Unterprojekte werden endgültig gelöscht. Das lässt sich nicht rückgängig machen.', project_leave_title: '„{name}“ verlassen?', project_leave_text: 'Du verlierst den Zugriff, bis dich jemand wieder einlädt.',
  link_copied: 'Link kopiert',

  folder_add: 'Neuer Ordner', folder_edit: 'Ordner umbenennen', folder_name: 'Ordnername', folder_delete: 'Ordner löschen', folder_delete_text: 'Seine Projekte bleiben erhalten und rücken eine Ebene nach oben.', folder_delete_title: 'Ordner „{name}“ löschen?',
  workspace_add: 'Neues Team', workspace_name: 'Teamname', workspace_open: 'Teamübersicht', workspace_no_projects: 'Noch keine Projekte',
  favorite_remove: 'Aus Favoriten entfernen', filter_label_open: 'Öffnen',

  drag_instructions: 'Mit Umschalt und Leertaste aufnehmen, mit den Pfeiltasten bewegen, mit Leertaste oder Eingabe ablegen, mit Escape abbrechen.',
  drag_start: '{item} aufgenommen.', drag_over: '{item} ist jetzt bei {target}.', drag_none: '{item} ist über keinem Ziel.', drag_end: '{item} abgelegt.', drag_cancel: 'Abgebrochen. {item} ist wieder am alten Platz.', drag_level: 'Ebene {n}',
});
