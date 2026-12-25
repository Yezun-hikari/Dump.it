import { getLang } from '../../i18n/index.ts';
import { fold } from './logic.ts';

/** One per line: emoji, English words, German words. The first word is the name. The most common ones come first. */
const LIST = `
👍 thumbsup +1 yes good like|Daumen hoch ja gut
👎 thumbsdown no bad dislike|Daumen runter nein schlecht
❤️ heart love red|Herz Liebe rot
🎉 tada party celebrate congratulations|Konfetti Party Feier Glückwunsch
😄 smile happy laugh|lächeln froh glücklich lachen
😂 joy tears lol laugh|Tränen lachen
🙏 pray please thanks|bitte danke beten
👏 clap applause bravo|klatschen Applaus bravo
🔥 fire hot lit|Feuer heiß
👀 eyes look see watch|Augen sehen schauen
✅ check done yes tick|erledigt Haken fertig ja
❌ cross no wrong cancel|Kreuz nein falsch abbrechen
❓ question|Fragezeichen Frage
❗ exclamation important|Ausrufezeichen wichtig
💯 hundred 100 perfect|hundert 100 perfekt
🚀 rocket launch ship|Rakete Start
💡 idea bulb light|Idee Glühbirne Licht
🤔 thinking hmm|nachdenken hmm grübeln
😀 grinning happy|grinsen froh
😁 beaming grin|strahlen grinsen
😆 laughing haha|lachen haha
😅 sweat relief nervous|Schweiß erleichtert nervös
🤣 rofl laugh|kugeln lachen
😊 blush happy|erröten froh
🙂 slight smile|leicht lächeln
🙃 upside down|kopfüber
😉 wink|zwinkern
😌 relieved calm|erleichtert ruhig
😍 heart eyes love|verliebt Herzaugen
🥰 adore love|anhimmeln verliebt
😘 kiss|Kuss
😋 yum tasty|lecker
😛 tongue|Zunge
😜 crazy wink tongue|verrückt Zunge
🤪 zany crazy|albern verrückt
🤗 hug|Umarmung umarmen
🤭 oops giggle|ups kichern
🤫 shush quiet|leise psst
🤐 zipper secret|Reißverschluss geheim
😐 neutral meh|neutral
😑 expressionless|ausdruckslos
😶 speechless|sprachlos
😏 smirk|schmunzeln
😒 unamused|genervt
🙄 rolling eyes|Augenrollen
😬 grimace awkward|Grimasse peinlich
😴 sleeping tired|schlafen müde
🥱 yawn tired|gähnen müde
😷 mask sick|Maske krank
🤒 fever sick|Fieber krank
🤕 hurt injured|verletzt
🤢 nauseated sick|übel krank
🤮 vomit|erbrechen
🤧 sneeze cold|niesen Erkältung
🥵 hot|heiß schwitzen
🥶 freezing cold|frieren kalt
😵 dizzy|schwindelig
🤯 mind blown explode|explodieren überwältigt
🤠 cowboy|Cowboy
🥳 partying birthday celebrate|feiern Geburtstag Party
😎 cool sunglasses|cool Sonnenbrille
🤓 nerd|Nerd Streber
🧐 monocle inspect|Monokel prüfen
😕 confused|verwirrt
😟 worried|besorgt
🙁 frown sad|traurig
😮 surprised wow open|überrascht wow
😲 astonished|erstaunt
😳 flushed|verlegen
🥺 pleading|flehen bettelnd
😨 fearful|ängstlich Angst
😰 anxious|Angstschweiß
😢 cry sad|weinen traurig
😭 sob cry|heulen weinen
😱 scream|schreien Schreck
😞 disappointed|enttäuscht
😩 weary|erschöpft
😤 huff triumph|schnauben
😡 angry rage mad|wütend sauer
🤬 swearing|fluchen
😇 angel innocent|Engel unschuldig
😈 devil|Teufel
💀 skull dead|Totenkopf tot
💩 poop|Haufen Kacke
🤡 clown|Clown
👻 ghost|Geist Gespenst
👽 alien|Außerirdischer
🤖 robot bot|Roboter
🙈 see no evil monkey|nichts sehen Affe
👋 wave hello bye|winken hallo tschüss
✋ hand stop|Hand halt
👌 ok perfect|okay perfekt
🤏 pinch small|wenig klein
✌️ victory peace|Sieg Frieden
🤞 fingers crossed luck|Daumen drücken Glück
🤘 rock metal|Rock Metal
🤙 call me|ruf an
👈 left point|links zeigen
👉 right point|rechts zeigen
👆 up point|oben zeigen
👇 down point|unten zeigen
✊ fist|Faust
👊 punch bump|Faust Schlag
🙌 raised hands hooray|Hände hoch hurra
🤝 handshake deal agree|Handschlag einverstanden
✍️ writing|schreiben
💪 muscle strong|Muskel stark
🧠 brain|Gehirn
🤷 shrug|Schulterzucken
🤦 facepalm|Stirn fassen
🙋 raise hand|melden
🏃 run hurry|rennen laufen eilig
🚶 walk|gehen
🧘 yoga meditate|Yoga meditieren
👤 person user|Person
👥 people team|Personen Team
👶 baby|Baby
👨‍👩‍👧 family|Familie
🧡 orange heart|orange Herz
💛 yellow heart|gelb Herz
💚 green heart|grün Herz
💙 blue heart|blau Herz
💜 purple heart|lila Herz
🖤 black heart|schwarz Herz
💔 broken heart|gebrochen Herz
✨ sparkles new|Funkeln neu
⭐ star favourite|Stern Favorit
🌟 glowing star|leuchtend Stern
⚡ zap lightning fast|Blitz schnell
💥 boom collision|Knall
💬 speech comment chat|Sprechblase Kommentar
💭 thought|Gedanke
💤 zzz sleep|schlafen
☀️ sun sunny|Sonne sonnig
🌙 moon night|Mond Nacht
☁️ cloud|Wolke
🌧️ rain|Regen
⛈️ storm thunder|Gewitter
❄️ snow cold winter|Schnee kalt Winter
☔ umbrella rain|Regenschirm
🌈 rainbow|Regenbogen
🌊 wave sea|Welle Meer
🌍 earth world|Erde Welt
🐶 dog|Hund
🐱 cat|Katze
🐭 mouse|Maus
🐰 rabbit|Hase Kaninchen
🦊 fox|Fuchs
🐻 bear|Bär
🐼 panda|Panda
🐷 pig|Schwein
🐸 frog|Frosch
🐵 monkey|Affe
🐔 chicken|Huhn
🐦 bird|Vogel
🐝 bee|Biene
🐛 bug|Käfer Raupe Fehler
🦋 butterfly|Schmetterling
🐢 turtle slow|Schildkröte langsam
🐟 fish|Fisch
🦄 unicorn|Einhorn
🐴 horse|Pferd
🐾 paws|Pfoten
🌱 seedling plant grow|Keimling Pflanze wachsen
🌳 tree|Baum
🌵 cactus|Kaktus
🍀 clover luck|Kleeblatt Glück
🌹 rose|Rose
🌻 sunflower|Sonnenblume
💐 bouquet flowers|Blumenstrauß
🍂 leaves autumn|Blätter Herbst
🍎 apple|Apfel
🍌 banana|Banane
🍓 strawberry|Erdbeere
🍋 lemon|Zitrone
🍇 grapes|Trauben
🥑 avocado|Avocado
🥕 carrot|Karotte Möhre
🍅 tomato|Tomate
🥔 potato|Kartoffel
🍞 bread|Brot
🥐 croissant|Croissant
🧀 cheese|Käse
🥚 egg|Ei
🍔 burger|Burger
🍟 fries|Pommes
🍕 pizza|Pizza
🌮 taco|Taco
🥗 salad|Salat
🍝 pasta spaghetti|Nudeln Spaghetti
🍜 noodles soup|Nudelsuppe
🍣 sushi|Sushi
🍦 icecream|Eis
🍪 cookie|Keks
🍫 chocolate|Schokolade
🎂 cake birthday|Kuchen Torte Geburtstag
☕ coffee tea|Kaffee Tee
🍵 tea|Tee
🥛 milk|Milch
🍺 beer|Bier
🍻 cheers beers|Prost Bier
🍷 wine|Wein
🥂 toast champagne|anstoßen Sekt
💧 water drop|Wasser Tropfen
🍽️ meal dinner eat|Essen Teller
⚽ soccer football|Fußball
🏀 basketball|Basketball
🎾 tennis|Tennis
🏋️ gym weights|Gewichte Fitness
🚴 cycling|Radfahren
🏊 swim|schwimmen
🎮 game|Videospiel spielen
🎲 dice|Würfel
🧩 puzzle|Puzzle
🎯 target goal|Ziel Zielscheibe
🏆 trophy win|Pokal gewinnen
🥇 gold medal first|Goldmedaille erster
🏁 finish flag|Zielflagge
🎨 art paint|Kunst malen
🎵 music note|Musik Note
🎧 headphones|Kopfhörer
🎸 guitar|Gitarre
🎬 movie film|Film
🎤 microphone sing|Mikrofon singen
📷 camera photo|Kamera Foto
🎁 gift present|Geschenk
🎈 balloon|Luftballon
🎄 christmas tree|Weihnachtsbaum Weihnachten
🎃 pumpkin halloween|Kürbis Halloween
🏠 house home|Haus Zuhause
🏢 office building|Büro Gebäude
🏫 school|Schule
🏥 hospital|Krankenhaus
🏦 bank|Bank
🛒 shopping cart|Einkaufswagen einkaufen
🏖️ beach holiday|Strand Urlaub
⛺ camping tent|Zelt Camping
⛰️ mountain|Berg
🚗 car|Auto
🚕 taxi|Taxi
🚌 bus|Bus
🚆 train|Zug Bahn
🚲 bicycle bike|Fahrrad
✈️ airplane flight travel|Flugzeug Flug Reise
🚢 ship|Schiff
🚚 truck delivery|Lastwagen Lieferung
🚦 traffic light|Ampel
🗺️ map|Karte Landkarte
📍 pin location|Stecknadel Ort
🧳 luggage travel|Koffer Reise
⏰ alarm clock|Wecker
⌛ hourglass wait|Sanduhr warten
⏳ time running|Zeit läuft
⏱️ stopwatch|Stoppuhr
📅 calendar date|Kalender Datum
📌 pushpin|Pinnnadel
📎 paperclip attachment|Büroklammer Anhang
📝 memo note write|Notiz schreiben
📋 clipboard|Klemmbrett
📁 folder|Ordner
📄 document page|Dokument Seite
📚 books study|Bücher lernen
📖 book read|Buch lesen
✏️ pencil|Stift Bleistift
📏 ruler|Lineal
✂️ scissors cut|Schere schneiden
📦 package box|Paket Karton
📬 mailbox|Briefkasten
✉️ envelope letter mail|Umschlag Brief
📧 email|E-Mail
📞 phone call|Telefon anrufen
📱 mobile smartphone|Handy Smartphone
💻 laptop computer|Laptop Computer
🖥️ desktop screen|Bildschirm
⌨️ keyboard|Tastatur
🖨️ printer print|Drucker drucken
🔋 battery|Akku Batterie
🔌 plug power|Stecker Strom
💾 save disk|Diskette speichern
📊 chart bar statistics|Diagramm Statistik
📈 increasing growth|steigend Wachstum
📉 decreasing|fallend
💰 money bag|Geldsack Geld
💶 euro money|Euro Geld
💳 credit card pay|Kreditkarte bezahlen
🧾 receipt bill|Beleg Rechnung
🔑 key|Schlüssel
🔒 lock closed|Schloss gesperrt
🔓 unlock open|offen entsperrt
🔔 bell notification|Glocke Benachrichtigung
🔕 mute silent|stumm
🔍 search magnifier|Lupe Suche
🔗 link|Link Kette
🔧 wrench fix|Schraubenschlüssel reparieren
🔨 hammer build|Hammer bauen
🛠️ tools|Werkzeug
⚙️ gear settings|Zahnrad Einstellungen
🧪 test tube experiment|Reagenzglas Test
💊 pill medicine|Tablette Medizin
💉 syringe vaccine|Spritze Impfung
🩺 stethoscope doctor|Stethoskop Arzt
🧹 broom clean|Besen putzen
🧺 laundry basket|Wäschekorb Wäsche
🧼 soap wash|Seife waschen
🚿 shower|Dusche
🛏️ bed|Bett
🪴 houseplant|Zimmerpflanze
🗑️ trash delete|Papierkorb löschen Müll
♻️ recycle|Recycling
👕 shirt clothes|Hemd Kleidung
👟 shoe sneaker|Schuh Turnschuh
👓 glasses|Brille
💍 ring wedding|Ring Hochzeit
👑 crown king|Krone König
⚠️ warning|Warnung Achtung
🚧 construction progress|Baustelle in Arbeit
🛑 stop|Stopp
🚫 forbidden|verboten
🆘 sos help|SOS Hilfe
🆕 new|neu
➕ plus add|Plus
➖ minus|Minus
➡️ right arrow|Pfeil rechts
⬅️ left arrow|Pfeil links
⬆️ up arrow|Pfeil hoch
⬇️ down arrow|Pfeil runter
🔄 refresh repeat|aktualisieren wiederholen
▶️ play|abspielen
⏸️ pause|Pause
🔴 red circle|rot Kreis
🟠 orange circle|orange Kreis
🟡 yellow circle|gelb Kreis
🟢 green circle|grün Kreis
🔵 blue circle|blau Kreis
🟣 purple circle|lila Kreis
⚫ black circle|schwarz Kreis
⚪ white circle|weiß Kreis
🏳️‍🌈 pride rainbow flag|Regenbogenflagge
🇩🇪 germany flag|Deutschland Flagge
🇦🇹 austria flag|Österreich Flagge
🇨🇭 switzerland flag|Schweiz Flagge
🇪🇺 europe flag|Europa Flagge
🇬🇧 britain flag|Großbritannien Flagge
🇺🇸 usa flag|USA Flagge
`;
export interface Emoji { emoji: string; en: string; de: string; words: string[] }
export const EMOJI: Emoji[] = LIST.trim().split('\n').map((line) => {
  const [, emoji, en, de] = /^(\S+) (.+)\|(.+)$/.exec(line)!;
  return { emoji: emoji!, en: en!, de: de!, words: fold(`${en} ${de}`).split(' ') };
});
export const emojiName = (e: Emoji) => (getLang() === 'de' ? e.de : e.en).split(' ')[0]!;

/** Every word of the query must start a word of either language; whole words first. */
export function searchEmoji(query: string): Emoji[] {
  const terms = fold(query).split(/[\s_-]+/).filter(Boolean);
  const whole = (e: Emoji) => Number(terms.every((q) => e.words.includes(q)));
  return EMOJI.filter((e) => terms.every((q) => e.words.some((w) => w.startsWith(q)))).sort((a, b) => whole(b) - whole(a));
}

/** The text if it is exactly one emoji. Several of them or normal text are no reaction. */
export const singleEmoji = (text: string): string | null =>
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(text) && [...new Intl.Segmenter().segment(text.trim())].length === 1 ? text.trim() : null;
