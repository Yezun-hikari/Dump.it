import type { Color, Lang, Layout } from '@dumpit/shared';

interface GalleryProject { color: Color; layout?: Layout; en: { name: string; tasks: string }; de: { name: string; tasks: string } }
export interface GalleryItem {
  id: string; category: 'personal' | 'work' | 'education' | 'home' | 'setups';
  en: { name: string; about: string }; de: { name: string; about: string };
  projects: GalleryProject[]; // more than one = setup
  labels?: Record<Lang, string[]>;
  filters?: Record<Lang, [name: string, query: string][]>;
}

/** Format of `tasks`: see toCsv() below. Both languages must have the same lines. */
export const GALLERY: GalleryItem[] = [
  {
    id: 'moving', category: 'home',
    en: { name: 'Moving house', about: 'From giving notice to the last empty box, sorted by how much time is left.' },
    de: { name: 'Umzug', about: 'Von der Kündigung bis zur letzten leeren Kiste, sortiert nach der Zeit, die noch bleibt.' },
    projects: [{
      color: 'orange',
      en: { name: 'Moving house', tasks: `
# Two months before
Give notice for the old flat | p1
Compare moving companies or ask friends
  Rent a van
  Collect boxes
Go through the cellar and give things away
# Two weeks before
Forward the post | p2
Report the new address
  Bank and insurance
  Employer
  Doctor
Pack what is not needed every day
# Moving day
Read the meters and take photos | p1
Put a box with tools, lamps and snacks within reach
Hand over the keys
# Afterwards
Register the new address with the city | p2
Put names on the bell and the letter box` },
      de: { name: 'Umzug', tasks: `
# Zwei Monate vorher
Alte Wohnung kündigen | p1
Umzugsfirmen vergleichen oder Freunde fragen
  Transporter mieten
  Kartons sammeln
Keller durchsehen und Sachen verschenken
# Zwei Wochen vorher
Post nachsenden lassen | p2
Neue Adresse mitteilen
  Bank und Versicherung
  Arbeitgeber
  Arztpraxis
Einpacken, was nicht täglich gebraucht wird
# Umzugstag
Zählerstände ablesen und fotografieren | p1
Kiste mit Werkzeug, Lampen und Snacks griffbereit stellen
Schlüssel übergeben
# Danach
Wohnsitz ummelden | p2
Klingel und Briefkasten beschriften` },
    }],
  },
  {
    id: 'trip', category: 'personal',
    en: { name: 'Trip', about: 'Booking, packing and leaving home without a second look at the stove.' },
    de: { name: 'Reise', about: 'Buchen, packen und losfahren, ohne noch einmal nach dem Herd zu sehen.' },
    projects: [{
      color: 'sky_blue',
      en: { name: 'Trip', tasks: `
# Plan
Agree on dates and budget | p2
Check whether passports are still valid | p1
Book the journey
Book a place to stay
# Pack
Documents
  Passport and tickets
  Health insurance card
Clothes for warm and cold days
Chargers and adapter
Medicine
# Before leaving
Ask somebody to water the plants
Take out the rubbish
Close windows and switch off devices` },
      de: { name: 'Reise', tasks: `
# Planen
Termin und Budget festlegen | p2
Gültigkeit der Ausweise prüfen | p1
Anreise buchen
Unterkunft buchen
# Packen
Unterlagen
  Ausweis und Tickets
  Versicherungskarte
Kleidung für warme und kalte Tage
Ladegeräte und Adapter
Medikamente
# Vor der Abfahrt
Jemanden zum Blumengießen finden
Müll rausbringen
Fenster schließen und Geräte ausschalten` },
    }],
  },
  {
    id: 'household', category: 'home',
    en: { name: 'Household', about: 'Recurring chores that share themselves out over week, month and year.' },
    de: { name: 'Haushalt', about: 'Wiederkehrende Aufgaben, verteilt auf Woche, Monat und Jahr.' },
    projects: [{
      color: 'mint_green',
      en: { name: 'Household', tasks: `
# Weekly
Do the laundry | every wednesday
Vacuum the floors | every saturday
Clean the bathroom | every saturday
Plan meals and write the shopping list | every sunday
# Monthly
Wipe out the fridge | every month
Wash towels and bedding at high heat | every 2 weeks
Descale the kettle | every month
# Rarely
Test the smoke detectors | every 6 months | p2
Clean the windows | every 3 months` },
      de: { name: 'Haushalt', tasks: `
# Wöchentlich
Wäsche waschen | jeden Mittwoch
Böden saugen | jeden Samstag
Bad putzen | jeden Samstag
Essen planen und Einkaufsliste schreiben | jeden Sonntag
# Monatlich
Kühlschrank auswischen | jeden Monat
Handtücher und Bettwäsche heiß waschen | alle 2 Wochen
Wasserkocher entkalken | jeden Monat
# Selten
Rauchmelder testen | alle 6 Monate | p2
Fenster putzen | alle 3 Monate` },
    }],
  },
  {
    id: 'exam', category: 'education',
    en: { name: 'Exam preparation', about: 'Collect the topics, learn in small parts and repeat them before the day.' },
    de: { name: 'Prüfungsvorbereitung', about: 'Themen sammeln, in kleinen Teilen lernen und vor dem Termin wiederholen.' },
    projects: [{
      color: 'violet',
      en: { name: 'Exam preparation', tasks: `
# Overview
Write down date, room and permitted aids | today | p1
List all topics | tomorrow
Collect old exams
# Learn
Topic 1
  Read and mark
  Write a summary
  Solve exercises
Topic 2
  Read and mark
  Write a summary
  Solve exercises
# Repeat
Solve an old exam against the clock | in 10 days | p2
Close the gaps | in 12 days
Pack the bag and go to bed early` },
      de: { name: 'Prüfungsvorbereitung', tasks: `
# Überblick
Termin, Raum und erlaubte Hilfsmittel notieren | heute | p1
Alle Themen auflisten | morgen
Alte Prüfungen besorgen
# Lernen
Thema 1
  Lesen und markieren
  Zusammenfassung schreiben
  Übungen lösen
Thema 2
  Lesen und markieren
  Zusammenfassung schreiben
  Übungen lösen
# Wiederholen
Alte Prüfung auf Zeit lösen | in 10 Tagen | p2
Lücken schließen | in 12 Tagen
Tasche packen und früh schlafen gehen` },
    }],
  },
  {
    id: 'job_search', category: 'work',
    en: { name: 'Job search', about: 'A board on which every application moves from idea to answer.' },
    de: { name: 'Jobsuche', about: 'Ein Board, auf dem jede Bewerbung von der Idee bis zur Antwort wandert.' },
    projects: [{
      color: 'blue', layout: 'board',
      en: { name: 'Job search', tasks: `
# Preparation
Update the CV | p1
Ask two people for a reference
Set up search alerts
# Interesting
Example: company, position
> Copy this card for each job. Contact, link and salary go here.
# Applied
Ask about the state after two weeks
# Interview
Prepare three questions of my own
# Answer
Compare offers` },
      de: { name: 'Jobsuche', tasks: `
# Vorbereitung
Lebenslauf aktualisieren | p1
Zwei Personen um eine Referenz bitten
Suchaufträge einrichten
# Interessant
Beispiel: Firma, Stelle
> Diese Karte für jede Stelle kopieren. Hierher kommen Kontakt, Link und Gehalt.
# Beworben
Nach zwei Wochen nach dem Stand fragen
# Gespräch
Drei eigene Fragen vorbereiten
# Antwort
Angebote vergleichen` },
    }],
  },
  {
    id: 'party', category: 'personal',
    en: { name: 'Party', about: 'Guests, food and music for a relaxed evening, for you as well.' },
    de: { name: 'Feier', about: 'Gäste, Essen und Musik für einen entspannten Abend, auch für dich.' },
    projects: [{
      color: 'magenta',
      en: { name: 'Party', tasks: `
# Invite
Set date and place | p1
Write the guest list
Send invitations
Ask about allergies
# Prepare
Plan food and drinks
  Something vegetarian
  Something without alcohol
Borrow chairs and glasses
Put together a playlist
Tell the neighbours
# On the day
Chill the drinks
Decorate
# Afterwards
Return what was borrowed
Share the photos` },
      de: { name: 'Feier', tasks: `
# Einladen
Termin und Ort festlegen | p1
Gästeliste schreiben
Einladungen verschicken
Nach Allergien fragen
# Vorbereiten
Essen und Getränke planen
  Etwas Vegetarisches
  Etwas ohne Alkohol
Stühle und Gläser leihen
Playlist zusammenstellen
Nachbarn Bescheid sagen
# Am Tag selbst
Getränke kalt stellen
Dekorieren
# Danach
Geliehenes zurückgeben
Fotos teilen` },
    }],
  },
  {
    id: 'bugs', category: 'work',
    en: { name: 'Bug tracker', about: 'Report, reproduce, fix and check software errors on a board.' },
    de: { name: 'Fehlerliste', about: 'Softwarefehler auf einem Board melden, nachstellen, beheben und prüfen.' },
    projects: [{
      color: 'red', layout: 'board',
      en: { name: 'Bug tracker', tasks: `
# Reported
Example: the page stays empty after logging in
> Steps, expected result, actual result, version
# Reproduced
Write a failing test first
# In progress
Look for the same mistake elsewhere
# To be checked
Try it on another device
# Released
Tell whoever reported it` },
      de: { name: 'Fehlerliste', tasks: `
# Gemeldet
Beispiel: Die Seite bleibt nach der Anmeldung leer
> Schritte, erwartetes Ergebnis, tatsächliches Ergebnis, Version
# Nachgestellt
Zuerst einen Test schreiben, der fehlschlägt
# In Arbeit
Denselben Fehler an anderen Stellen suchen
# Zu prüfen
Auf einem anderen Gerät ausprobieren
# Veröffentlicht
Der meldenden Person Bescheid geben` },
    }],
  },
  {
    id: 'launch', category: 'work',
    en: { name: 'Product launch', about: 'The way from a finished product to its first customers.' },
    de: { name: 'Produktstart', about: 'Der Weg vom fertigen Produkt zu den ersten Kunden.' },
    projects: [{
      color: 'grape',
      en: { name: 'Product launch', tasks: `
# Foundation
Describe the target group in one sentence | p1
Fix the price
Agree on a launch date | p1
# Material
Write the product page
Take pictures or record a short video
Collect frequent questions
# Launch week
Let five people test the order process | p2
Inform existing contacts
Publish the announcement
# Review
Sort the feedback | in 30 days
Decide on the next three improvements | in 35 days` },
      de: { name: 'Produktstart', tasks: `
# Grundlage
Zielgruppe in einem Satz beschreiben | p1
Preis festlegen
Starttermin vereinbaren | p1
# Material
Produktseite schreiben
Bilder machen oder ein kurzes Video aufnehmen
Häufige Fragen sammeln
# Startwoche
Fünf Personen den Bestellvorgang testen lassen | p2
Bestehende Kontakte informieren
Ankündigung veröffentlichen
# Rückblick
Rückmeldungen sortieren | in 30 Tagen
Die nächsten drei Verbesserungen festlegen | in 35 Tagen` },
    }],
  },
  {
    id: 'meetings', category: 'work',
    en: { name: 'Team meeting', about: 'A standing agenda, so that the weekly meeting ends on time and with results.' },
    de: { name: 'Teambesprechung', about: 'Eine feste Tagesordnung, damit das wöchentliche Treffen pünktlich und mit Ergebnissen endet.' },
    projects: [{
      color: 'teal',
      en: { name: 'Team meeting', tasks: `
# Every time
Collect topics until the evening before | every monday
Hold the meeting | every tuesday 10:00
Send out decisions and who does what | every tuesday 15:00
# Topics for next time
Example: who covers the holidays?
# Decisions
> Short and with a date
# Parked
Topics without a date` },
      de: { name: 'Teambesprechung', tasks: `
# Jedes Mal
Themen bis zum Vorabend sammeln | jeden Montag
Besprechung abhalten | jeden Dienstag 10:00
Beschlüsse und Zuständigkeiten verschicken | jeden Dienstag 15:00
# Themen für das nächste Mal
Beispiel: Wer vertritt in den Ferien?
# Beschlüsse
> Kurz und mit Datum
# Geparkt
Themen ohne Termin` },
    }],
  },
  {
    id: 'content_plan', category: 'work',
    en: { name: 'Content calendar', about: 'Plan posts, videos or newsletters in a calendar instead of at the last minute.' },
    de: { name: 'Redaktionsplan', about: 'Beiträge, Videos oder Newsletter im Kalender planen statt in letzter Minute.' },
    projects: [{
      color: 'salmon', layout: 'calendar',
      en: { name: 'Content calendar', tasks: `
# Ideas
Note ten questions the audience asks | today
# In the works
First post | in 3 days
  Draft
  Picture
  Have somebody read it
Second post | in 10 days
  Draft
  Picture
  Have somebody read it
# Routine
Look at the numbers and pick the best topic | every month` },
      de: { name: 'Redaktionsplan', tasks: `
# Ideen
Zehn Fragen des Publikums notieren | heute
# In Arbeit
Erster Beitrag | in 3 Tagen
  Entwurf
  Bild
  Gegenlesen lassen
Zweiter Beitrag | in 10 Tagen
  Entwurf
  Bild
  Gegenlesen lassen
# Routine
Zahlen ansehen und das beste Thema auswählen | jeden Monat` },
    }],
  },
  {
    id: 'onboarding', category: 'work',
    en: { name: 'New colleague', about: 'What has to be ready on the first day, and what can wait until the first month.' },
    de: { name: 'Neu im Team', about: 'Was am ersten Tag bereit sein muss und was bis zum ersten Monat Zeit hat.' },
    projects: [{
      color: 'lime_green',
      en: { name: 'New colleague', tasks: `
# Before the first day
Order computer and phone | p1
Set up accounts | p1
Name somebody who answers questions
# First day
Show the workplace and introduce everybody
Explain tools and working hours
Have lunch together
# First week
Hand over a small task of their own | in 3 days
Talk about the first impressions | in 7 days
# First month
Agree on goals | in 14 days
Ask what is still unclear | in 30 days` },
      de: { name: 'Neu im Team', tasks: `
# Vor dem ersten Tag
Computer und Telefon bestellen | p1
Zugänge einrichten | p1
Ansprechperson für Fragen festlegen
# Erster Tag
Arbeitsplatz zeigen und alle vorstellen
Werkzeuge und Arbeitszeiten erklären
Gemeinsam zu Mittag essen
# Erste Woche
Eine kleine eigene Aufgabe übergeben | in 3 Tagen
Über die ersten Eindrücke sprechen | in 7 Tagen
# Erster Monat
Ziele vereinbaren | in 14 Tagen
Fragen, was noch unklar ist | in 30 Tagen` },
    }],
  },
  {
    id: 'habits', category: 'personal',
    en: { name: 'Habits', about: 'Small steps every day. Fewer habits hold longer, so delete what does not fit.' },
    de: { name: 'Gewohnheiten', about: 'Jeden Tag kleine Schritte. Weniger hält länger, also lösche, was nicht passt.' },
    projects: [{
      color: 'yellow',
      en: { name: 'Habits', tasks: `
# Morning
Drink a glass of water | every day
Choose the most important task of the day | every weekday
# During the day
Go for a walk | every day
Exercise for 20 minutes | every monday
# Evening
Read ten pages | every day
Put the phone away an hour before sleeping | every day
# Look back
Keep, change or drop a habit | every month` },
      de: { name: 'Gewohnheiten', tasks: `
# Morgens
Ein Glas Wasser trinken | jeden Tag
Die wichtigste Aufgabe des Tages auswählen | jeden Werktag
# Tagsüber
Spazieren gehen | jeden Tag
20 Minuten Sport | jeden Montag
# Abends
Zehn Seiten lesen | jeden Tag
Handy eine Stunde vor dem Schlafen weglegen | jeden Tag
# Rückblick
Eine Gewohnheit behalten, ändern oder streichen | jeden Monat` },
    }],
  },
  {
    id: 'tax', category: 'personal',
    en: { name: 'Tax return', about: 'Collect receipts first, then fill in the forms in one go.' },
    de: { name: 'Steuererklärung', about: 'Erst alle Belege sammeln, dann die Formulare in einem Rutsch ausfüllen.' },
    projects: [{
      color: 'olive_green',
      en: { name: 'Tax return', tasks: `
# Collect
Wage statement | p2
Certificates of insurance and bank
Receipts for work
  Travel
  Equipment
  Training
Donations
# Fill in
Take over last year's data
Enter income and expenses
Check everything the next day
# Finish
Send it before the deadline | p1
File copies and receipts
Compare the assessment with the calculation` },
      de: { name: 'Steuererklärung', tasks: `
# Sammeln
Lohnsteuerbescheinigung | p2
Bescheinigungen von Versicherung und Bank
Belege für die Arbeit
  Fahrten
  Arbeitsmittel
  Fortbildung
Spenden
# Ausfüllen
Daten vom Vorjahr übernehmen
Einnahmen und Ausgaben eintragen
Am nächsten Tag alles prüfen
# Abschließen
Vor Ablauf der Frist abschicken | p1
Kopien und Belege ablegen
Bescheid mit der Berechnung vergleichen` },
    }],
  },
  {
    id: 'setup_clear_head', category: 'setups',
    en: { name: 'Clear head', about: 'Three projects, labels and filters for people who want to write everything down and look through it once a week.' },
    de: { name: 'Kopf frei', about: 'Drei Projekte, Etiketten und Filter für alle, die alles aufschreiben und einmal pro Woche durchsehen wollen.' },
    labels: { en: ['five_minutes', 'waiting', 'phone'], de: ['fünf_Minuten', 'warten', 'Telefon'] },
    filters: {
      en: [['Now', 'today | overdue'], ['Quick ones', '@five_minutes & !@waiting'], ['Without a date', 'no date & !subtask']],
      de: [['Jetzt', 'heute | überfällig'], ['Schnell erledigt', '@fünf_Minuten & !@warten'], ['Ohne Datum', 'kein Datum & !Unteraufgabe']],
    },
    projects: [
      {
        color: 'blue',
        en: { name: 'Next steps', tasks: `
Every task here can be started right away
> If something needs several steps, make a project or sub-tasks of it.
Make an appointment @phone @five_minutes
Answer from the workshop @waiting | in 5 days` },
        de: { name: 'Nächste Schritte', tasks: `
Jede Aufgabe hier lässt sich sofort beginnen
> Braucht etwas mehrere Schritte, mach daraus ein Projekt oder Unteraufgaben.
Termin vereinbaren @Telefon @fünf_Minuten
Antwort der Werkstatt @warten | in 5 Tagen` },
      },
      {
        color: 'grey',
        en: { name: 'Some day', tasks: `
# Would be nice
Learn an instrument
Visit the mountains
# Books and films` },
        de: { name: 'Irgendwann', tasks: `
# Wäre schön
Ein Instrument lernen
In die Berge fahren
# Bücher und Filme` },
      },
      {
        color: 'mint_green',
        en: { name: 'Weekly review', tasks: `
Empty the inbox | every friday
Look at the calendar of the next two weeks | every friday
Follow up on everything I am waiting for | every friday
Move something out of Some day or delete it | every month` },
        de: { name: 'Wochenrückblick', tasks: `
Eingang leeren | jeden Freitag
Kalender der nächsten zwei Wochen ansehen | jeden Freitag
Bei allem nachfragen, worauf ich warte | jeden Freitag
Etwas aus Irgendwann vorziehen oder löschen | jeden Monat` },
      },
    ],
  },
  {
    id: 'setup_semester', category: 'setups',
    en: { name: 'Semester', about: 'Courses, deadlines and student life in three projects.' },
    de: { name: 'Semester', about: 'Kurse, Abgaben und Studienalltag in drei Projekten.' },
    labels: { en: ['reading', 'exercise_sheet', 'group'], de: ['Lesen', 'Übungsblatt', 'Gruppe'] },
    filters: {
      en: [['Hand in soon', 'p1 & 7 days'], ['To read', '@reading']],
      de: [['Bald abgeben', 'p1 & 7 Tage'], ['Zu lesen', '@Lesen']],
    },
    projects: [
      {
        color: 'violet',
        en: { name: 'Courses', tasks: `
# Course A
Go through the lecture notes @reading | every tuesday
Hand in the exercise sheet @exercise_sheet | every thursday | p1
# Course B
Go through the lecture notes @reading | every wednesday
Meet the study group @group | every friday` },
        de: { name: 'Kurse', tasks: `
# Kurs A
Vorlesung nacharbeiten @Lesen | jeden Dienstag
Übungsblatt abgeben @Übungsblatt | jeden Donnerstag | p1
# Kurs B
Vorlesung nacharbeiten @Lesen | jeden Mittwoch
Lerngruppe treffen @Gruppe | jeden Freitag` },
      },
      {
        color: 'red',
        en: { name: 'Papers and exams', tasks: `
# Term paper
Choose a topic and have it approved | in 14 days | p2
Collect literature @reading
Write the outline
Write the first version
Correct and hand in | p1
# Exams
Register for all exams | in 21 days | p1` },
        de: { name: 'Hausarbeiten und Prüfungen', tasks: `
# Hausarbeit
Thema wählen und absprechen | in 14 Tagen | p2
Literatur sammeln @Lesen
Gliederung schreiben
Erste Fassung schreiben
Korrigieren und abgeben | p1
# Prüfungen
Zu allen Prüfungen anmelden | in 21 Tagen | p1` },
      },
      {
        color: 'taupe',
        en: { name: 'Organisation', tasks: `
Pay the semester fee | p1
Return library books | every month
Check the budget | every month` },
        de: { name: 'Organisatorisches', tasks: `
Semesterbeitrag bezahlen | p1
Bücher in der Bibliothek zurückgeben | jeden Monat
Ausgaben prüfen | jeden Monat` },
      },
    ],
  },
  {
    id: 'setup_freelance', category: 'setups',
    en: { name: 'Freelance work', about: 'Customers, invoices and advertising each get their own place.' },
    de: { name: 'Selbstständig', about: 'Aufträge, Rechnungen und Werbung bekommen jeweils ihren eigenen Platz.' },
    labels: { en: ['customer', 'billable'], de: ['Kunde', 'abrechenbar'] },
    filters: {
      en: [['Customers today', '@customer & (today | overdue)'], ['To be invoiced', '@billable']],
      de: [['Kunden heute', '@Kunde & (heute | überfällig)'], ['Noch abrechnen', '@abrechenbar']],
    },
    projects: [
      {
        color: 'blue', layout: 'board',
        en: { name: 'Orders', tasks: `
# Enquiry
Example: customer, topic @customer
> Budget, date, contact
# Offer sent
Ask again after a week @customer
# In progress
Send an interim result @customer @billable
# Finished
Ask for a review` },
        de: { name: 'Aufträge', tasks: `
# Anfrage
Beispiel: Kunde, Thema @Kunde
> Budget, Termin, Kontakt
# Angebot verschickt
Nach einer Woche nachfragen @Kunde
# In Arbeit
Zwischenstand schicken @Kunde @abrechenbar
# Abgeschlossen
Um eine Bewertung bitten` },
      },
      {
        color: 'green',
        en: { name: 'Money', tasks: `
Write invoices | every friday | p2
Check incoming payments | every monday
File receipts | every month
Put money aside for taxes | every month` },
        de: { name: 'Finanzen', tasks: `
Rechnungen schreiben | jeden Freitag | p2
Zahlungseingänge prüfen | jeden Montag
Belege ablegen | jeden Monat
Geld für Steuern zurücklegen | jeden Monat` },
      },
      {
        color: 'magenta',
        en: { name: 'Finding customers', tasks: `
Show a finished piece of work on the website | every month
Write to a former customer | every 2 weeks
Update the portfolio | every 3 months` },
        de: { name: 'Kunden gewinnen', tasks: `
Eine fertige Arbeit auf der Website zeigen | jeden Monat
Einen früheren Kunden anschreiben | alle 2 Wochen
Portfolio aktualisieren | alle 3 Monate` },
      },
    ],
  },
];

const cells = (...values: (string | number)[]) => values.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(',');

/**
 * Plain text of the gallery as CSV. `# Section`, one task per line with two spaces per level, `> description` of the line
 * before. Behind a task ` | p1` and ` | every friday`.
 */
function toCsv(text: string, lang: Lang): string {
  const rows: (string | number)[][] = [];
  for (const line of text.split('\n')) {
    const content = line.trim();
    if (!content) continue;
    if (content.startsWith('# ')) rows.push(['section', content.slice(2), '', '', '', '', '']);
    else if (content.startsWith('> ')) rows.at(-1)![2] = content.slice(2);
    else {
      const [name = '', ...options] = content.split(' | ');
      const priority = options.find((o) => /^p[1-4]$/.test(o))?.[1] ?? 4;
      const date = options.find((o) => !/^p[1-4]$/.test(o)) ?? '';
      rows.push(['task', name, '', priority, 1 + (line.length - line.trimStart().length) / 2, date, lang]);
    }
  }
  return [cells('TYPE', 'CONTENT', 'DESCRIPTION', 'PRIORITY', 'INDENT', 'DATE', 'DATE_LANG'), ...rows.map((r) => cells(...r))].join('\n');
}

/** One language of a gallery entry, ready to show and to use. */
export const inLanguage = (item: GalleryItem, lang: Lang) => ({
  id: item.id, kind: item.projects.length > 1 ? 'setup' : 'project', category: item.category, color: item.projects[0]!.color, layout: item.projects[0]!.layout ?? 'list', ...item[lang],
  projects: item.projects.map((p) => ({ name: p[lang].name, color: p.color, layout: p.layout ?? 'list' as const, csv: toCsv(p[lang].tasks, lang) })),
  labels: item.labels?.[lang] ?? [], filters: item.filters?.[lang] ?? [],
});
