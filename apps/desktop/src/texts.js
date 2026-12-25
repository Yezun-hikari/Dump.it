const de = {
  show: 'Dump.it öffnen', quick_add: 'Aufgabe hinzufügen', ramble: 'Aufgaben diktieren', quit: 'Beenden',
  taken: 'von anderem Programm belegt',
  file: 'Datei', edit: 'Bearbeiten', view: 'Ansicht',
  new_window: 'Aktuelle Ansicht in neuem Fenster', new_home: 'Neues Fenster', close: 'Fenster schließen',
  undo: 'Rückgängig', redo: 'Wiederholen', cut: 'Ausschneiden', copy: 'Kopieren', paste: 'Einfügen',
  paste_plain: 'Ohne Formatierung einfügen', select_all: 'Alles auswählen', copy_link: 'Link kopieren',
  add_word: 'Zum Wörterbuch hinzufügen',
  on_top: 'Immer im Vordergrund', reload: 'Neu laden', zoom_in: 'Vergrößern', zoom_out: 'Verkleinern', zoom_reset: 'Originalgröße',
  fullscreen: 'Vollbild', devtools: 'Entwicklertools',
  about: 'Über Dump.it', hide: 'Dump.it ausblenden', hide_others: 'Andere ausblenden', unhide: 'Alle einblenden', quit_app: 'Dump.it beenden',
  window: 'Fenster', minimize: 'Im Dock ablegen', zoom: 'Zoomen', front: 'Alle nach vorne bringen',
  complete: 'Erledigen', snooze: (/** @type {number} */ minutes) => `In ${minutes} Min. erinnern`,
};
/** @type {typeof de} */
const en = {
  show: 'Open Dump.it', quick_add: 'Add task', ramble: 'Dictate tasks', quit: 'Quit',
  taken: 'used by another program',
  file: 'File', edit: 'Edit', view: 'View',
  new_window: 'Current view in new window', new_home: 'New window', close: 'Close window',
  undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste',
  paste_plain: 'Paste without formatting', select_all: 'Select all', copy_link: 'Copy link',
  add_word: 'Add to dictionary',
  on_top: 'Always on top', reload: 'Reload', zoom_in: 'Zoom in', zoom_out: 'Zoom out', zoom_reset: 'Actual size',
  fullscreen: 'Full screen', devtools: 'Developer tools',
  about: 'About Dump.it', hide: 'Hide Dump.it', hide_others: 'Hide others', unhide: 'Show all', quit_app: 'Quit Dump.it',
  window: 'Window', minimize: 'Minimize', zoom: 'Zoom', front: 'Bring all to front',
  complete: 'Complete', snooze: (/** @type {number} */ minutes) => `Remind in ${minutes} min`,
};
export const texts = (/** @type {string} */ locale) => (locale.startsWith('de') ? de : en);
