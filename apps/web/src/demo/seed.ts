import { addDays, nowContext, parseDate, toInstant, type Due, type Lang } from '@dumpit/shared';
import type { DemoServer } from './server.ts';

/** Sample data. All dates are relative to now, so the demo never looks abandoned. Ids are fixed, so links survive a reload. */
export function seed(server: DemoServer, lang: Lang): void {
  const { store, me } = server;
  const L = <T>(en: T, de: T): T => (lang === 'de' ? de : en);
  const mia = 'demo-mia', jonas = 'demo-jonas';
  server.addUser(mia, 'Mia Berger');
  server.addUser(jonas, 'Jonas Klein');

  const settings = store.get('user_settings', me)!;
  const ctx = nowContext(new Date().toISOString(), settings);
  const today = ctx.now.slice(0, 10);
  const day = (n: number, time = '') => (time ? `${addDays(today, n)}T${time}:00` : addDays(today, n));
  const due = (n: number, time = ''): Due => ({ date: day(n, time), timezone: null, string: day(n, time).replace('T', ' ').slice(0, 16), lang, is_recurring: false });
  const every = (n: number, repeat: string, time = ''): Due => {
    const rule = `${repeat} ${time}`.trim();
    if (!parseDate(rule, lang, ctx)?.is_recurring) throw new Error(`No rule: ${rule}`);
    return { date: day(n, time), timezone: null, string: rule, lang, is_recurring: true };
  };
  /** Never later than now, so that what was done "today" also works in the early morning. */
  const at = (n: number, time = '09:00') => new Date(Math.min(Date.now(), toInstant(day(n, time), settings.timezone))).toISOString();

  let n = 0;
  const run = (type: string, args: Record<string, unknown>, when = at(-30), user = me) => server.run({ uuid: `seed-${++n}`, type, args }, user, when);
  const task = (id: string, place: Record<string, unknown>, content: string, more: Record<string, unknown> = {}, when?: string, user?: string) =>
    run('task_add', { id, content, ...place, ...more }, when, user);
  const done = (id: string, when: string, user?: string) => run('task_complete', { id }, when, user);

  const urgent = L('urgent', 'dringend'), waiting = L('waiting', 'warten'), errands = L('errands', 'unterwegs'), quick = L('5min', '5min');
  for (const [name, color] of [[urgent, 'red'], [waiting, 'yellow'], [errands, 'teal'], [quick, 'lime_green']]) run('label_add', { id: `label-${color}`, name, color, is_favorite: color === 'teal' });

  // ---------- shared project as a board ----------
  const web = 'website';
  run('project_add', { id: web, name: L('Website relaunch', 'Website-Relaunch'), color: 'blue', is_favorite: true, description: L('New website for the bakery. Launch at the end of next month.', 'Neue Website für die Bäckerei. Start Ende nächsten Monats.') });
  run('view_options_set', { view: `project:${web}`, everyone: true, layout: 'board' });
  server.join(web, mia, 'read_write');
  server.join(web, jonas, 'read_write');
  const [ideas, progress, review, ready] = ['web-ideas', 'web-progress', 'web-review', 'web-ready'];
  for (const [id, name] of [[ideas, L('Ideas', 'Ideen')], [progress, L('In progress', 'In Arbeit')], [review, L('Review', 'Prüfung')], [ready, L('Ready to launch', 'Bereit')]]) run('section_add', { id, project_id: web, name });
  task('web-newsletter', { section_id: ideas }, L('Newsletter for regular customers', 'Newsletter für Stammkunden'), { priority: 3 });
  task('web-order', { section_id: ideas }, L('Order cakes online', 'Torten online bestellen'), { assignee_id: jonas, description: L('Start small: three cakes, pick-up only.', 'Klein anfangen: drei Torten, nur Abholung.') });
  task('web-map', { section_id: ideas }, L('Show all shops on a map', 'Alle Filialen auf einer Karte zeigen'));
  task('web-home', { section_id: progress }, L('Design the home page', 'Startseite gestalten'), { priority: 1, assignee_id: me, due: due(0, '14:00'), duration: { amount: 90, unit: 'minute' }, labels: [urgent], description: L('The **opening hours** must be visible without scrolling.', 'Die **Öffnungszeiten** müssen ohne Scrollen sichtbar sein.') });
  task('web-home-1', { parent_id: 'web-home' }, L('Sketch three variants', 'Drei Varianten skizzieren'));
  task('web-home-2', { parent_id: 'web-home' }, L('Choose colours and fonts', 'Farben und Schriften festlegen'));
  task('web-home-3', { parent_id: 'web-home' }, L('Check the phone version', 'Handy-Ansicht prüfen'));
  done('web-home-1', at(-1, '15:20'));
  task('web-photos', { section_id: progress }, L('Take photos in the bakery', 'Fotos in der Backstube machen'), { priority: 2, assignee_id: mia, due: due(1, '06:30'), labels: [errands] });
  task('web-texts', { section_id: progress }, L('Write the texts for "About us"', 'Texte für „Über uns“ schreiben'), { assignee_id: jonas, due: due(3), deadline: { date: day(7), lang } });
  task('web-legal', { section_id: review }, L('Have the privacy policy checked', 'Datenschutzerklärung prüfen lassen'), { priority: 2, assignee_id: me, due: due(-1), labels: [waiting] });
  task('web-speed', { section_id: review }, L('Measure loading time on slow networks', 'Ladezeit bei langsamem Netz messen'), { assignee_id: mia, due: due(4) });
  task('web-domain', { section_id: ready }, L('Move the domain', 'Domain umziehen'), { priority: 3, assignee_id: jonas, due: due(9) });
  for (const [id, content, days, user] of [
    ['web-old-1', L('Collect wishes of the team', 'Wünsche im Team sammeln'), -20, mia], ['web-old-2', L('Compare hosting offers', 'Hosting-Angebote vergleichen'), -13, me], ['web-old-3', L('Agree on the budget', 'Budget abstimmen'), -8, me],
  ] as const) { task(id, { project_id: web }, content); done(id, at(days, '11:00'), user); }
  const comment = (id: string, place: Record<string, unknown>, content: string, when: string, user: string) => run('comment_add', { id, content, ...place }, when, user);
  comment('comment-1', { task_id: 'web-home' }, L('I like the second variant best. The bread photo could be larger.', 'Mir gefällt die zweite Variante am besten. Das Brotfoto darf größer sein.'), at(-1, '16:05'), mia);
  comment('comment-2', { task_id: 'web-home' }, L('Good idea, I will try it.', 'Gute Idee, probiere ich aus.'), at(-1, '16:30'), me);
  comment('comment-3', { task_id: 'web-home' }, L('Please keep the old logo until the new signs are up.', 'Bitte das alte Logo behalten, bis die neuen Schilder hängen.'), at(0, '08:10'), jonas);
  run('comment_react', { id: 'comment-2', emoji: '👍' }, at(-1, '16:40'), mia);

  // ---------- private projects ----------
  run('project_add', { id: 'home', name: L('Home', 'Zuhause'), color: 'mint_green', is_favorite: true });
  for (const [id, name] of [['home-chores', L('Chores', 'Haushalt')], ['home-shopping', L('Shopping', 'Einkaufen')], ['home-balcony', L('Balcony', 'Balkon')]]) run('section_add', { id, project_id: 'home', name });
  task('bins', { section_id: 'home-chores' }, L('Take out the bins', 'Müll rausbringen'), { priority: 2, due: every(-21, L('every week', 'jede Woche'), '19:00') });
  task('plants', { section_id: 'home-chores' }, L('Water the plants', 'Blumen gießen'), { due: every(-24, L('every 3 days', 'alle 3 Tage')), labels: [quick] });
  task('laundry', { section_id: 'home-chores' }, L('Do the laundry', 'Wäsche waschen'), { due: every(-20, L('every 5 days', 'alle 5 Tage')) });
  for (const [id, text] of [['shop-1', L('Coffee beans', 'Kaffeebohnen')], ['shop-2', L('Olive oil', 'Olivenöl')], ['shop-3', L('Light bulbs, E14', 'Glühbirnen, E14')]] as const) task(id, { section_id: 'home-shopping' }, text, { labels: [errands] }, at(-2));
  task('herbs', { section_id: 'home-balcony' }, L('Plant herbs', 'Kräuter pflanzen'), { due: due(5), description: L('Basil, chives, mint (in its own pot!)', 'Basilikum, Schnittlauch, Minze (im eigenen Topf!)') });
  task('shelf', { section_id: 'home-balcony' }, L('Build a shelf for the pots', 'Regal für die Töpfe bauen'), { due: due(6, '10:00'), duration: { amount: 120, unit: 'minute' } });

  run('project_add', { id: 'trip', name: L('Trip to Lisbon', 'Reise nach Lissabon'), color: 'orange' });
  for (const [id, name] of [['trip-plan', L('Plan', 'Planen')], ['trip-pack', L('Pack', 'Packen')]]) run('section_add', { id, project_id: 'trip', name });
  task('flights', { section_id: 'trip-plan' }, L('Book flights', 'Flüge buchen'), { priority: 1 });
  done('flights', at(-5, '20:15'));
  task('hotel', { section_id: 'trip-plan' }, L('Find a place to stay in Alfama', 'Unterkunft in Alfama suchen'), { priority: 1, due: due(0), deadline: { date: day(2), lang } });
  task('passport', { section_id: 'trip-plan' }, L('Check whether the passport is still valid', 'Prüfen, ob der Ausweis noch gültig ist'), { due: due(2), labels: [quick] });
  task('tram', { section_id: 'trip-plan' }, L('Read about [tram 28](https://en.wikipedia.org/wiki/Trams_in_Lisbon)', 'Über die [Straßenbahn 28](https://de.wikipedia.org/wiki/Straßenbahn_Lissabon) lesen'));
  for (const [id, text] of [['pack-1', L('Sun cream', 'Sonnencreme')], ['pack-2', L('Charger', 'Ladegerät')], ['pack-3', L('Comfortable shoes', 'Bequeme Schuhe')]]) task(id!, { section_id: 'trip-pack' }, text!);

  run('project_add', { id: 'habits', name: L('Health', 'Gesundheit'), color: 'magenta' });
  task('run', { project_id: 'habits' }, L('Go for a run', 'Laufen gehen'), { due: every(-20, L('every 2 days', 'alle 2 Tage'), '18:00'), duration: { amount: 45, unit: 'minute' } });
  task('stretch', { project_id: 'habits' }, L('Stretch for ten minutes', 'Zehn Minuten dehnen'), { due: every(-27, L('every day', 'jeden Tag'), '07:30'), duration: { amount: 10, unit: 'minute' } });
  task('read', { project_id: 'habits' }, L('Read 20 pages', '20 Seiten lesen'), { due: every(-27, L('every day', 'jeden Tag'), '21:30') });
  task('dentist', { project_id: 'habits' }, L('Dentist', 'Zahnarzt'), { due: due(2, '08:30'), duration: { amount: 60, unit: 'minute' } });
  run('reminder_add', { id: 'reminder-1', task_id: 'dentist', type: 'relative', minute_offset: 60 });

  task('inbox-1', {}, L('Call Grandma', 'Oma anrufen'), { due: due(0, '17:00') }, at(-1));
  task('inbox-2', {}, L('Idea: a birthday quiz about Jonas', 'Idee: Geburtstagsquiz über Jonas'), {}, at(-1, '21:00'));
  task('inbox-3', {}, L('Return the parcel', 'Paket zurückschicken'), { labels: [errands], due: due(-1) }, at(-3));
  task('inbox-4', {}, L('Compare electricity tariffs', 'Stromtarife vergleichen'), { priority: 3, deadline: { date: day(12), lang } }, at(-4));

  run('filter_add', { id: 'filter-now', name: L('Important this week', 'Wichtig diese Woche'), query: '(p1 | p2) & 7 days | overdue', lang: 'en', color: 'red', is_favorite: true });
  run('filter_add', { id: 'filter-errands', name: L('Out and about', 'Unterwegs'), query: `@${errands} & !assigned to: others`, lang: 'en', color: 'teal' });
  run('filter_add', { id: 'filter-team', name: L('Waiting for others', 'Wartet auf andere'), query: 'assigned to: others', lang: 'en', color: 'grape' });

  // ---------- history: every repeating task was done until it is due today or later ----------
  const small = L(['Answer mails', 'Pay the bill', 'Tidy the desk', 'Sort photos'], ['Mails beantworten', 'Rechnung bezahlen', 'Schreibtisch aufräumen', 'Fotos sortieren']);
  for (let d = -27; d < 0; d++) {
    ['stretch', 'read', 'plants', 'bins', 'laundry', 'run'].forEach((id, i) => {
      if (store.get('task', id)!.due!.date.slice(0, 10) <= day(d)) done(id, at(d, `${10 + i}:15`));
    });
    small.slice(0, 1 + ((d + 28) % 4)).forEach((content, i) => {
      const id = `small-${-d}-${i}`;
      task(id, { project_id: i % 2 ? 'home' : 'inbox' }, content, {}, at(d, '08:00'));
      done(id, at(d, `${16 + i}:40`));
    });
  }
  done('stretch', at(0, '07:40'));

  const notify = (id: string, type: 'item_assigned' | 'note_added', actor_id: string, when: string, more: { text: string; comment_id?: string; is_unread: boolean; task_id: string }) =>
    store.put('notification', { id, created_at: when, updated_at: when, user_id: me, type, actor_id, project_id: web, workspace_id: null, invitation: null, comment_id: null, ...more });
  notify('notification-1', 'item_assigned', jonas, at(-2, '10:00'), { task_id: 'web-legal', text: store.get('task', 'web-legal')!.content, is_unread: false });
  notify('notification-2', 'note_added', jonas, at(0, '08:10'), { task_id: 'web-home', comment_id: 'comment-3', text: store.get('task', 'web-home')!.content, is_unread: true });
}
