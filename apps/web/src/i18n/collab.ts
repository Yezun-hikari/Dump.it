import { define } from './define.ts';

export default define({
  sort: 'Sort', sort_manual: 'Manual', sort_az: 'A to Z', sort_za: 'Z to A', no_match: 'Nothing found', reorder: 'Move {name}',
  restore: 'Restore', restored: 'Project restored', move_personal: 'Make personal',

  // projects
  show: 'Show', show_active: 'Active', show_archived: 'Archived', show_all: 'All', show_joined: 'Joined', show_unjoined: 'Not joined',
  search_projects: 'Search projects', no_projects: 'No projects yet', no_archived: 'No archived projects', archived_hint: 'A restored project comes back alone at the end of the list, without its parent.',
  members: ['{n} person', '{n} people'], restricted: 'Restricted', public: 'Public', add_favorite: 'Add {name} to favourites', remove_favorite: 'Remove {name} from favourites',
  progress: '{done} of {all} tasks completed', join: 'Join', joined: 'You have joined “{name}”', preview: 'Preview', preview_text: 'You are looking at a preview. Join to work on this project; it then appears in your sidebar.', empty_project: 'No open tasks.',

  select: 'Select', select_one: 'Select {name}', select_stop: 'Stop selecting', selected: ['{n} selected', '{n} selected'],
  bulk_move: ['Move {n} project', 'Move {n} projects'], bulk_moved: 'Projects moved', bulk_move_personal: 'Personal projects then belong to the team. A project with sub-projects becomes a folder of its own.', bulk_move_skipped: 'These stay where they are, because you may not move them or they belong to another team: {names}',
  bulk_archive: ['Archive {n} project?', 'Archive {n} projects?'], bulk_archive_text: 'Sub-projects are archived too. Team projects disappear for everyone in the team, personal ones only for you.', bulk_archive_skipped: 'You may not archive these: {names}', bulk_archived: ['{n} project archived', '{n} projects archived'],
  menu_mail: 'Mail address', menu_feed: 'Calendar feed (iCal)', address_manage: 'You can delete the address in the settings at any time.',

  // sharing
  share_title: 'Share “{name}”', invite: 'Invite', invite_who: 'Names or e-mail addresses', invite_hint: 'Separate several with a comma.', invite_role: 'Role', invite_unknown: 'Not a known person or address: {names}',
  invite_nobody: 'Enter at least one address.', invite_mail: 'An e-mail with the link was sent. You can also pass on the link yourself.', invite_no_mail: 'This server sends no e-mails. Pass on this link yourself; it only works for one person.',
  invite_link_for: 'Invitation link for {email}', invite_member: '{email} is already a member.', invite_accepted: '{email} has been added.', invite_guest: 'People outside the team join as guests and see only this project.', invite_no_guests: 'This team does not allow guests. Only team members can be invited.',
  people: 'People', you: '{name} (you)', pending: 'Pending invitations', pending_since: 'Invited on {date}', new_link: 'New link', withdraw: 'Withdraw', withdraw_title: 'Withdraw the invitation for {email}?', withdraw_text: 'The link stops working.',
  role_creator: 'Created the project', role_admin: 'Admin', role_read_write: 'Can edit everything', role_edit_only: 'Can edit tasks', role_complete_only: 'Can comment and complete', role_of: 'Role of {name}',
  remove_member: 'Remove {name}', remove_title: 'Remove {name}?', remove_text: 'Tasks assigned to this person become unassigned. Comments stay.', remove: 'Remove', leave: 'Leave project', former_user: 'Deleted account',
  access: 'Access', access_restricted: 'Restricted', access_restricted_text: 'Only invited people can open it.', access_team: 'Team', access_team_text: 'Everyone in the team can find, preview and join it.',
  access_public: 'Public', access_public_text: 'Anyone with the link can read it without an account, including comments and attachments.', access_admin: 'Only team admins can publish a project.', access_off: 'Public projects are switched off on this server.',
  public_link: 'Public link', public_renew: 'Create new link', public_renew_text: 'The old link stops working.', hide_people: 'Hide names on the public page', no_copies: 'Forbid copying', no_copies_hint: 'Asks other apps that open the link not to offer a copy.', copy_internal: 'Copy link for members',
  default_role: 'Role for new people',

  // moving
  move_title: 'Move “{name}” to a team', move_team: 'Team', move_folder: 'Folder', move: 'Move', move_subs: ['Its sub-project moves along. A folder with the name of this project holds both.', 'Its {n} sub-projects move along. A folder with the name of this project holds all of them.'], move_guests: 'People outside the team become guests.', moved: 'Project moved',
  move_personal_title: 'Make “{name}” personal?', move_personal_text: 'The project leaves the team. Its members keep access.',

  // teams
  tab_projects: 'Projects', tab_people: 'People', tab_insights: 'Insights', tab_settings: 'Settings', team_missing: 'This team does not exist or you are not a member.', guest_text: 'You are a guest in this team and see only the projects you were invited to.',
  folder: 'Folder {name}', invite_team: 'Invite to “{name}”', invite_team_link: 'Invitation link of the team', invite_team_link_hint: 'Anyone with this link can join as a member.', team_admin: 'Admin', team_member: 'Member', team_guest: 'Guest',
  search_people: 'Search people', col_name: 'Name', col_role: 'Role', col_assigned: 'Assigned', col_overdue: 'Overdue', counts_hint: 'The numbers cover all projects of the team that you can see. The task lists behind them show only projects you have joined.',
  show_assigned: ['{n} assigned task of {name}', '{n} assigned tasks of {name}'], show_overdue: ['{n} overdue task of {name}', '{n} overdue tasks of {name}'], remove_team_text: 'This person loses access to all projects of the team. Tasks become unassigned, comments stay. Projects nobody else is in go to an admin.',
  col_project: 'Project', col_status: 'Status', col_progress: 'Progress', col_health: 'Health', col_risk: 'At risk', health_hint: 'Health is the share of open tasks that are overdue or were postponed at least three times: below 10 % excellent, below 25 % on track, below 50 % at risk, otherwise critical.',
  health_excellent: 'Excellent', health_on_track: 'On track', health_at_risk: 'At risk', health_critical: 'Critical', health_pending: 'No open tasks',
  status_none: 'No status', status_planned: 'Planned', status_in_progress: 'In progress', status_paused: 'Paused', status_completed: 'Completed', status_canceled: 'Cancelled', status_of: 'Status of {name}',
  logo: 'Logo', logo_upload: 'Upload picture', logo_remove: 'Remove picture', logo_hint: 'JPG, PNG or WebP, up to 4 MB', team_name: 'Team name', team_description: 'Description', saved: 'Saved',
  new_projects: 'New projects', default_access: 'Access to new projects', default_people: 'Always add these people', guests: 'Allow guests', guests_hint: 'People outside the team can then be invited to single projects.',
  link_on: 'Invitation link', link_on_hint: 'Anyone who has the link can join the team.', danger: 'Leave or delete', team_leave: 'Leave team', team_leave_title: 'Leave “{name}”?', team_leave_text: 'You lose access to all its projects until somebody invites you again.', team_last_admin: 'You are the last admin. Make somebody else admin first, or delete the team.',
  team_delete: 'Delete team', team_delete_title: 'Delete “{name}”?', team_delete_text: 'All projects of the team ({n}) with their tasks and files are deleted for everyone, immediately and for good.', team_delete_confirm: 'Enter the name of the team to confirm',

  // public page
  public_missing: 'This project is not public', public_missing_text: 'The link is wrong or no longer valid.', public_note: 'Read-only view', public_open: 'Open Dump.it', comments: ['{n} comment', '{n} comments'], unknown_author: 'Somebody', attachment: 'Attachment',
  priority: 'Priority {n}', due: 'Date', deadline: 'Deadline {date}', assigned_to: 'Assigned to {name}',

  // names of the project icons
  icon_briefcase: 'Briefcase', icon_folder: 'Folder', icon_diagram: 'Diagram', icon_headset: 'Headset', icon_microphone: 'Microphone', icon_flag: 'Flag', icon_bullseye: 'Target', icon_house: 'House', icon_heart: 'Heart', icon_airplane: 'Airplane',
  icon_gift: 'Gift', icon_pin: 'Pin', icon_school_cap: 'School', icon_lightbulb: 'Light bulb, idea', icon_star: 'Star', icon_command_prompt: 'Terminal', icon_laptop: 'Laptop, computer', icon_envelope: 'Letter, mail', icon_calendar: 'Calendar', icon_person: 'Person',
  icon_sofa: 'Sofa, furniture', icon_cup_and_heat_waves: 'Coffee, tea', icon_paintpalette: 'Palette, art', icon_broom: 'Broom, cleaning', icon_sun_max: 'Sun', icon_moon: 'Moon', icon_beach_umbrella: 'Beach, holiday', icon_pizza: 'Pizza, food', icon_checkmark_line_3: 'Checklist',
  icon_basketball: 'Ball, sport', icon_face_smiling: 'Smile', icon_dog: 'Dog, pet', icon_dollarsign: 'Money', icon_smartphone: 'Phone', icon_person_2: 'People, team', icon_chart_line_uptrend_xyaxis_in_square: 'Chart', icon_laboratory_flask: 'Laboratory, science', icon_telescope: 'Telescope',
  icon_book: 'Book', icon_document: 'Document', icon_sparkles: 'Sparkles', icon_video: 'Video, film', icon_paintbrush: 'Brush', icon_puzzlepiece_extension: 'Puzzle', icon_clock: 'Clock, time', icon_pills: 'Medicine', icon_birthday_cake: 'Cake, birthday', icon_stethoscope: 'Doctor, health', icon_apple: 'Apple, fruit',
}, {
  sort: 'Sortieren', sort_manual: 'Manuell', sort_az: 'A bis Z', sort_za: 'Z bis A', no_match: 'Nichts gefunden', reorder: '{name} verschieben',
  restore: 'Wiederherstellen', restored: 'Projekt wiederhergestellt', move_personal: 'In persönliches Projekt umwandeln',

  show: 'Anzeigen', show_active: 'Aktiv', show_archived: 'Archiviert', show_all: 'Alle', show_joined: 'Beigetreten', show_unjoined: 'Nicht beigetreten',
  search_projects: 'Projekte suchen', no_projects: 'Noch keine Projekte', no_archived: 'Keine archivierten Projekte', archived_hint: 'Ein wiederhergestelltes Projekt kommt allein ans Ende der Liste zurück, ohne sein übergeordnetes Projekt.',
  members: ['{n} Person', '{n} Personen'], restricted: 'Eingeschränkt', public: 'Öffentlich', add_favorite: '{name} zu Favoriten hinzufügen', remove_favorite: '{name} aus Favoriten entfernen',
  progress: '{done} von {all} Aufgaben erledigt', join: 'Beitreten', joined: 'Du bist „{name}“ beigetreten', preview: 'Vorschau', preview_text: 'Das ist eine Vorschau. Tritt bei, um an dem Projekt mitzuarbeiten; danach steht es in deiner Seitenleiste.', empty_project: 'Keine offenen Aufgaben.',
  select: 'Auswählen', select_one: '{name} auswählen', select_stop: 'Auswahl beenden', selected: ['{n} ausgewählt', '{n} ausgewählt'],
  bulk_move: ['{n} Projekt verschieben', '{n} Projekte verschieben'], bulk_moved: 'Projekte verschoben', bulk_move_personal: 'Persönliche Projekte gehören danach dem Team. Ein Projekt mit Unterprojekten wird ein eigener Ordner.', bulk_move_skipped: 'Diese bleiben, wo sie sind, weil du sie nicht verschieben darfst oder sie zu einem anderen Team gehören: {names}',
  bulk_archive: ['{n} Projekt archivieren?', '{n} Projekte archivieren?'], bulk_archive_text: 'Unterprojekte werden mit archiviert. Teamprojekte verschwinden für alle im Team, persönliche nur für dich.', bulk_archive_skipped: 'Diese darfst du nicht archivieren: {names}', bulk_archived: ['{n} Projekt archiviert', '{n} Projekte archiviert'],
  menu_mail: 'E-Mail-Adresse', menu_feed: 'Kalender-Feed (iCal)', address_manage: 'Du kannst die Adresse jederzeit in den Einstellungen löschen.',

  share_title: '„{name}“ teilen', invite: 'Einladen', invite_who: 'Namen oder E-Mail-Adressen', invite_hint: 'Mehrere mit Komma trennen.', invite_role: 'Rolle', invite_unknown: 'Keine bekannte Person oder Adresse: {names}',
  invite_nobody: 'Gib mindestens eine Adresse ein.', invite_mail: 'Eine E-Mail mit dem Link wurde verschickt. Du kannst den Link auch selbst weitergeben.', invite_no_mail: 'Dieser Server verschickt keine E-Mails. Gib den Link selbst weiter; er gilt nur für eine Person.',
  invite_link_for: 'Einladungslink für {email}', invite_member: '{email} ist schon Mitglied.', invite_accepted: '{email} wurde hinzugefügt.', invite_guest: 'Personen außerhalb des Teams kommen als Gäste dazu und sehen nur dieses Projekt.', invite_no_guests: 'Dieses Team erlaubt keine Gäste. Nur Teammitglieder können eingeladen werden.',
  people: 'Personen', you: '{name} (du)', pending: 'Offene Einladungen', pending_since: 'Eingeladen am {date}', new_link: 'Neuer Link', withdraw: 'Zurückziehen', withdraw_title: 'Einladung für {email} zurückziehen?', withdraw_text: 'Der Link gilt dann nicht mehr.',
  role_creator: 'Hat das Projekt erstellt', role_admin: 'Admin', role_read_write: 'Darf alles bearbeiten', role_edit_only: 'Darf Aufgaben bearbeiten', role_complete_only: 'Darf kommentieren und erledigen', role_of: 'Rolle von {name}',
  remove_member: '{name} entfernen', remove_title: '{name} entfernen?', remove_text: 'Aufgaben dieser Person sind danach niemandem zugewiesen. Kommentare bleiben.', remove: 'Entfernen', leave: 'Projekt verlassen', former_user: 'Gelöschtes Konto',
  access: 'Zugriff', access_restricted: 'Eingeschränkt', access_restricted_text: 'Nur eingeladene Personen können es öffnen.', access_team: 'Team', access_team_text: 'Alle im Team können es finden, ansehen und beitreten.',
  access_public: 'Öffentlich', access_public_text: 'Wer den Link hat, kann es ohne Konto lesen, auch Kommentare und Anhänge.', access_admin: 'Nur Team-Admins können ein Projekt veröffentlichen.', access_off: 'Öffentliche Projekte sind auf diesem Server abgeschaltet.',
  public_link: 'Öffentlicher Link', public_renew: 'Neuen Link erstellen', public_renew_text: 'Der alte Link gilt dann nicht mehr.', hide_people: 'Namen auf der öffentlichen Seite verbergen', no_copies: 'Kopieren untersagen', no_copies_hint: 'Bittet andere Apps, die den Link öffnen, keine Kopie anzubieten.', copy_internal: 'Link für Mitglieder kopieren',
  default_role: 'Rolle für neue Personen',

  move_title: '„{name}“ in ein Team verschieben', move_team: 'Team', move_folder: 'Ordner', move: 'Verschieben', move_subs: ['Sein Unterprojekt kommt mit. Ein Ordner mit dem Namen dieses Projekts nimmt beide auf.', 'Seine {n} Unterprojekte kommen mit. Ein Ordner mit dem Namen dieses Projekts nimmt alle auf.'], move_guests: 'Personen außerhalb des Teams werden Gäste.', moved: 'Projekt verschoben',
  move_personal_title: '„{name}“ persönlich machen?', move_personal_text: 'Das Projekt verlässt das Team. Seine Mitglieder behalten den Zugriff.',

  tab_projects: 'Projekte', tab_people: 'Personen', tab_insights: 'Auswertung', tab_settings: 'Einstellungen', team_missing: 'Dieses Team gibt es nicht oder du gehörst nicht dazu.', guest_text: 'Du bist Gast in diesem Team und siehst nur die Projekte, zu denen du eingeladen wurdest.',
  folder: 'Ordner {name}', invite_team: 'Zu „{name}“ einladen', invite_team_link: 'Einladungslink des Teams', invite_team_link_hint: 'Wer diesen Link hat, kann als Mitglied beitreten.', team_admin: 'Admin', team_member: 'Mitglied', team_guest: 'Gast',
  search_people: 'Personen suchen', col_name: 'Name', col_role: 'Rolle', col_assigned: 'Zugewiesen', col_overdue: 'Überfällig', counts_hint: 'Die Zahlen umfassen alle Projekte des Teams, die du sehen kannst. Die Aufgabenlisten dahinter zeigen nur Projekte, denen du beigetreten bist.',
  show_assigned: ['{n} zugewiesene Aufgabe von {name}', '{n} zugewiesene Aufgaben von {name}'], show_overdue: ['{n} überfällige Aufgabe von {name}', '{n} überfällige Aufgaben von {name}'], remove_team_text: 'Die Person verliert den Zugriff auf alle Projekte des Teams. Aufgaben sind danach niemandem zugewiesen, Kommentare bleiben. Projekte ohne andere Mitglieder gehen an einen Admin.',
  col_project: 'Projekt', col_status: 'Status', col_progress: 'Fortschritt', col_health: 'Zustand', col_risk: 'Gefährdet', health_hint: 'Der Zustand ist der Anteil offener Aufgaben, die überfällig sind oder mindestens dreimal verschoben wurden: unter 10 % ausgezeichnet, unter 25 % im Plan, unter 50 % gefährdet, sonst kritisch.',
  health_excellent: 'Ausgezeichnet', health_on_track: 'Im Plan', health_at_risk: 'Gefährdet', health_critical: 'Kritisch', health_pending: 'Keine offenen Aufgaben',
  status_none: 'Kein Status', status_planned: 'Geplant', status_in_progress: 'In Arbeit', status_paused: 'Pausiert', status_completed: 'Abgeschlossen', status_canceled: 'Abgebrochen', status_of: 'Status von {name}',
  logo: 'Logo', logo_upload: 'Bild hochladen', logo_remove: 'Bild entfernen', logo_hint: 'JPG, PNG oder WebP, bis 4 MB', team_name: 'Teamname', team_description: 'Beschreibung', saved: 'Gespeichert',
  new_projects: 'Neue Projekte', default_access: 'Zugriff auf neue Projekte', default_people: 'Diese Personen immer hinzufügen', guests: 'Gäste erlauben', guests_hint: 'Personen außerhalb des Teams können dann zu einzelnen Projekten eingeladen werden.',
  link_on: 'Einladungslink', link_on_hint: 'Wer den Link hat, kann dem Team beitreten.', danger: 'Verlassen oder löschen', team_leave: 'Team verlassen', team_leave_title: '„{name}“ verlassen?', team_leave_text: 'Du verlierst den Zugriff auf alle Projekte des Teams, bis dich jemand wieder einlädt.', team_last_admin: 'Du bist der letzte Admin. Mache zuerst jemand anderen zum Admin oder lösche das Team.',
  team_delete: 'Team löschen', team_delete_title: '„{name}“ löschen?', team_delete_text: 'Alle Projekte des Teams ({n}) mit ihren Aufgaben und Dateien werden für alle sofort und endgültig gelöscht.', team_delete_confirm: 'Gib zur Bestätigung den Namen des Teams ein',

  public_missing: 'Dieses Projekt ist nicht öffentlich', public_missing_text: 'Der Link ist falsch oder gilt nicht mehr.', public_note: 'Nur zum Lesen', public_open: 'Dump.it öffnen', comments: ['{n} Kommentar', '{n} Kommentare'], unknown_author: 'Jemand', attachment: 'Anhang',
  priority: 'Priorität {n}', due: 'Datum', deadline: 'Frist {date}', assigned_to: 'Zugewiesen an {name}',

  icon_briefcase: 'Aktentasche, Arbeit', icon_folder: 'Ordner', icon_diagram: 'Diagramm', icon_headset: 'Kopfhörer', icon_microphone: 'Mikrofon', icon_flag: 'Flagge', icon_bullseye: 'Zielscheibe', icon_house: 'Haus', icon_heart: 'Herz', icon_airplane: 'Flugzeug, Reise',
  icon_gift: 'Geschenk', icon_pin: 'Stecknadel', icon_school_cap: 'Schule, Studium', icon_lightbulb: 'Glühbirne, Idee', icon_star: 'Stern', icon_command_prompt: 'Terminal', icon_laptop: 'Laptop, Computer', icon_envelope: 'Brief, Mail', icon_calendar: 'Kalender', icon_person: 'Person',
  icon_sofa: 'Sofa, Möbel', icon_cup_and_heat_waves: 'Kaffee, Tee', icon_paintpalette: 'Palette, Kunst', icon_broom: 'Besen, Putzen', icon_sun_max: 'Sonne', icon_moon: 'Mond', icon_beach_umbrella: 'Strand, Urlaub', icon_pizza: 'Pizza, Essen', icon_checkmark_line_3: 'Checkliste',
  icon_basketball: 'Ball, Sport', icon_face_smiling: 'Lächeln', icon_dog: 'Hund, Haustier', icon_dollarsign: 'Geld', icon_smartphone: 'Handy, Telefon', icon_person_2: 'Personen, Team', icon_chart_line_uptrend_xyaxis_in_square: 'Kurve, Statistik', icon_laboratory_flask: 'Labor, Wissenschaft', icon_telescope: 'Fernrohr',
  icon_book: 'Buch', icon_document: 'Dokument', icon_sparkles: 'Funkeln', icon_video: 'Video, Film', icon_paintbrush: 'Pinsel', icon_puzzlepiece_extension: 'Puzzle', icon_clock: 'Uhr, Zeit', icon_pills: 'Medikamente', icon_birthday_cake: 'Kuchen, Geburtstag', icon_stethoscope: 'Arzt, Gesundheit', icon_apple: 'Apfel, Obst',
});
