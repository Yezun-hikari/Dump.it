import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  GITHUB_LIMITS, GITHUB_REACTIONS, GITHUB_REPO,
  type GithubComment, type GithubDetail, type GithubItem, type GithubItemPatch, type GithubLabel, type GithubNewIssue, type GithubPreview, type GithubReaction, type GithubReactions, type GithubRepo, type GithubStatus, type GithubUnreadItem, type GithubUser, type Lang,
} from '@dumpit/shared';
import { Markdown } from '../ui/Markdown.tsx';
import { DemoError, type DemoServer } from './server.ts';

const ME = 'alex-winter-demo';
/** Fewer than on the real server, so that "older comments" can be seen. */
const COMMENTS = 5;
type Stored = Omit<GithubDetail, 'can' | 'comment_count' | 'older_cursor' | 'body_html'>;
type Repo = GithubRepo & { can_triage: boolean; labels: GithubLabel[] };

const missing = () => new DemoError(404, 'not_found');
const need = <T>(value: T | undefined): T => { if (value === undefined) throw missing(); return value; };

/**
 * Stands in for GitHub, which renders the texts on the real server.
 * shortcut: blocks end at an empty line and only tables, tasks and HTML on its own lines go beyond ui/Markdown.tsx; more when a text of the demo needs it.
 */
function html(body: string): string {
  const blocks = body.replace(/\r\n?/g, '\n').replace(/^<!--[^]*?-->\n?/gm, '').match(/^```[^]*?(?:^```|(?![^]))|^[^\n][^]*?(?=\n\s*\n|\n```|(?![^]))/gm) ?? [];
  return blocks.map((block) => {
    if (/^<[!/a-z]/i.test(block)) return block;
    const [head, line, ...rows] = block.split('\n').map((row) => row.replace(/^\||\|$/g, '').split('|'));
    if (block.startsWith('|') && line?.every((c) => /^\s*:?-+:?\s*$/.test(c))) {
      const row = (cells: string[], tag: string) => `<tr>${cells.map((c) => `<${tag}>${html(c.trim()).replace(/^<p>|<\/p>$/g, '')}</${tag}>`).join('')}</tr>`;
      return `<table><thead>${row(head!, 'th')}</thead><tbody>${rows.map((x) => row(x, 'td')).join('')}</tbody></table>`;
    }
    const markup = renderToStaticMarkup(createElement(Markdown, { text: block })).replace(/^<div class="markdown">|<\/div>$/g, '');
    return (block.startsWith('```') ? markup : markup.replace(/\n/g, '<br>'))
      .replace(/<(\/?)h([3-6])>/g, (_, end: string, level: string) => `<${end}h${Number(level) - 2}>`)
      .replace(/<li>\[([ xX])\] /g, (_, mark: string) => `<li class="task-list-item"><input type="checkbox"${mark === ' ' ? '' : ' checked'}> `);
  }).join('\n');
}

/** GitHub of the demo page: invented people and repositories, everything in memory. */
export class DemoGithub {
  private readonly server: DemoServer;
  private readonly people: GithubUser[] = [
    { login: ME, name: 'Alex Winter' }, { login: 'mia-berger-demo', name: 'Mia Berger' }, { login: 'jonas-klein-demo', name: 'Jonas Klein' }, { login: 'sofia-lind-demo', name: 'Sofia Lind' }, { login: 'crumb-fan-demo', name: null },
  ];
  private readonly repos: Repo[];
  private readonly items: Stored[] = [];
  private unread: GithubUnreadItem[] = [];
  private status: GithubStatus = { connected: true, needs_reconnect: false, login: ME, method: 'oauth', device_flow: true, repos: ['example-bakery/website', 'alex-winter-demo/recipe-box'] };
  private polls = 0;
  private count = 0;

  constructor(server: DemoServer, lang: Lang) {
    this.server = server;
    const L = <T>(en: T, de: T): T => (lang === 'de' ? de : en);
    const label = (name: string, color: string, description: string | null = null): GithubLabel => ({ name, color, description });
    const bug = label('bug', 'd73a4a', L('Something is broken', 'Etwas ist kaputt')), idea = label('enhancement', 'a2eeef', L('New feature', 'Neue Funktion')), docs = label('documentation', '0075ca'), first = label('good first issue', '7057ff', L('Good for newcomers', 'Gut für den Einstieg'));
    this.repos = [
      { name: 'example-bakery/website', description: L('Website of the bakery', 'Website der Bäckerei'), is_private: false, can_triage: true, labels: [bug, idea, docs, first] },
      { name: 'alex-winter-demo/recipe-box', description: L('Collects recipes', 'Sammelt Rezepte'), is_private: false, can_triage: true, labels: [bug, idea] },
      { name: 'example-bakery/orders', description: L('Orders and pick-up times', 'Bestellungen und Abholzeiten'), is_private: true, can_triage: true, labels: [bug, idea] },
      { name: 'crumb-fan-demo/oven-timer', description: L('A timer that smells good', 'Ein Timer, der gut riecht'), is_private: false, can_triage: false, labels: [bug] },
    ];
    const at = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    const [web, recipes, orders, timer] = this.repos.map((r) => r.name) as [string, string, string, string];
    const [mia, jonas, sofia, fan] = this.people.slice(1).map((p) => p.login) as [string, string, string, string];
    const add = (repo: string, number: number, title: string, author: string, hours: number, more: Partial<Stored> = {}, comments: [author: string, body: string, hours: number, reactions?: GithubReactions[]][] = []) => {
      const url = `https://github.com/${repo}/${more.is_pr ? 'pull' : 'issues'}/${number}`;
      this.items.push({
        id: `item-${++this.count}`, repo, number, title, url, is_pr: false, state: 'open', state_reason: null, is_draft: false, author, labels: [], assignees: [], body: '', reactions: [], is_locked: false, task_id: null,
        created_at: at(hours + 40), updated_at: at(hours), comments: comments.map(([who, body, h, reactions = []]) => this.comment(url, who, body, at(h), reactions)), ...more,
      });
    };

    add(web, 42, L('Opening hours are cut off on small phones', 'Öffnungszeiten sind auf kleinen Handys abgeschnitten'), jonas, 1, {
      labels: [bug, first], assignees: [ME], reactions: [{ content: 'THUMBS_UP', count: 3, mine: false }, { content: 'EYES', count: 1, mine: true }],
      body: L(
        '<!-- Please describe the problem -->\r\n### What happens\r\n\r\nBelow 360 pixels the last line of the opening hours is missing.\r\n\r\n<img width="320" alt="Screenshot of the home page" src="https://example.com/hours.png">\r\n\r\n### Steps\r\n\r\n1. Open the home page on a small phone\r\n2. Scroll to **Opening hours**\r\n\r\n- [x] checked in Firefox\r\n- [ ] checked in Safari\r\n\r\n<details><summary>Style that causes it</summary>\r\n\r\n```css\r\n.hours { height: 120px; overflow: hidden; } /* <br> */\r\n```\r\n\r\n</details>',
        '<!-- Bitte beschreibe das Problem -->\r\n### Was passiert\r\n\r\nUnter 360 Pixeln fehlt die letzte Zeile der Öffnungszeiten.\r\n\r\n<img width="320" alt="Bildschirmfoto der Startseite" src="https://example.com/hours.png">\r\n\r\n### Schritte\r\n\r\n1. Startseite auf einem kleinen Handy öffnen\r\n2. Zu **Öffnungszeiten** scrollen\r\n\r\n- [x] in Firefox geprüft\r\n- [ ] in Safari geprüft\r\n\r\n<details><summary>Stil, der es verursacht</summary>\r\n\r\n```css\r\n.hours { height: 120px; overflow: hidden; } /* <br> */\r\n```\r\n\r\n</details>'),
    }, [
      [mia, L('I can confirm this on my old phone.', 'Kann ich auf meinem alten Handy bestätigen.'), 30],
      [ME, L('Thanks for the report! I will have a look.', 'Danke für die Meldung! Ich sehe es mir an.'), 28, [{ content: 'HEART', count: 2, mine: false }]],
      [jonas, L('The holiday notice has the same problem, by the way.', 'Der Hinweis zu den Feiertagen hat übrigens das gleiche Problem.'), 26],
      [sofia, L('`min-height` instead of `height` should be enough.', '`min-height` statt `height` sollte reichen.'), 20, [{ content: 'ROCKET', count: 1, mine: false }]],
      [ME, L('Good idea, I will try it today.', 'Gute Idee, das probiere ich heute aus.'), 18],
      [mia, L('While you are at it: the font could be a little larger.', 'Wenn du schon dabei bist: Die Schrift darf etwas größer sein.'), 5],
      [jonas, L(`@${ME} can this be part of the launch?`, `@${ME} schaffen wir das bis zum Start?`), 1],
    ]);
    add(web, 45, L('Show which cakes are sold out', 'Anzeigen, welche Torten ausverkauft sind'), mia, 7, { labels: [idea], body: L(`Customers ask every day. @${ME} what do you think?`, `Danach wird jeden Tag gefragt. @${ME} was meinst du?`) }, [[sofia, L('The till already knows it, we only have to ask.', 'Die Kasse weiß es schon, wir müssen sie nur fragen.'), 7]]);
    add(web, 38, L('Write a guide for the new photos', 'Anleitung für die neuen Fotos schreiben'), ME, 50, { labels: [docs], body: L('Size, format and where they belong.', 'Größe, Format und wohin sie gehören.') });
    add(web, 31, L('Newsletter form accepts empty addresses', 'Newsletter-Formular nimmt leere Adressen an'), ME, 90, { labels: [bug], assignees: [ME, jonas], state: 'closed', state_reason: 'completed' }, [[jonas, L('Fixed and online.', 'Behoben und online.'), 90, [{ content: 'HOORAY', count: 2, mine: true }]]]);
    add(web, 27, L('Snow on the page in winter', 'Schneefall auf der Seite im Winter'), fan, 200, { labels: [idea], assignees: [ME], state: 'closed', state_reason: 'not_planned', is_locked: true }, [[ME, L('Pretty, but too slow on old phones.', 'Hübsch, aber auf alten Handys zu langsam.'), 200]]);
    add(web, 44, L('Load the photos later', 'Fotos später laden'), sofia, 3, { is_pr: true, labels: [idea], body: L('Makes the first page twice as fast.\r\n\r\nPart of the work for the launch.', 'Macht die erste Seite doppelt so schnell.\r\n\r\nGehört zu den Arbeiten für den Start.') }, [[jonas, L('Works well on my phone.', 'Läuft gut auf meinem Handy.'), 3]]);
    add(web, 43, L('New colours for the menu', 'Neue Farben für die Speisekarte'), ME, 22, { is_pr: true, is_draft: true, body: L('Still trying things out.', 'Noch am Ausprobieren.') });
    add(web, 40, L('Repair the map', 'Karte reparieren'), jonas, 70, { is_pr: true, state: 'merged' });
    add(recipes, 12, L('Convert cups to grams', 'Tassen in Gramm umrechnen'), sofia, 12, { labels: [idea], assignees: [ME], body: L('| Cup | Gram |\r\n|---|---|\r\n| Flour | 125 |\r\n| Sugar | 200 |', '| Tasse | Gramm |\r\n|---|---|\r\n| Mehl | 125 |\r\n| Zucker | 200 |') });
    add(recipes, 9, L('Search ignores umlauts', 'Suche ignoriert Umlaute'), ME, 60, { labels: [bug], assignees: [ME] });
    add(orders, 5, L('Pick-up time jumps by one hour', 'Abholzeit springt um eine Stunde'), jonas, 9, { labels: [bug], assignees: [ME, mia], body: L('Only for orders around midnight.', 'Nur bei Bestellungen um Mitternacht.') });
    add(timer, 3, L('Ring louder', 'Lauter klingeln'), ME, 110, { body: L('I burned the rolls. Twice.', 'Mir sind die Brötchen verbrannt. Zweimal.') });

    const note = (repo: string, number: number, reason: string) => {
      const { title, is_pr, updated_at } = this.find(repo, number);
      this.unread.push({ thread_id: `thread-${number}`, repo, number, title, is_pr, reason, updated_at });
    };
    note(web, 42, 'mention');
    note(web, 44, 'review_requested');
    note(orders, 5, 'assign');
  }

  private comment(url: string, author: string, body: string, created_at: string, reactions: GithubReactions[] = []): GithubComment {
    const id = `comment-${++this.count}`;
    const mine = author === ME;
    return { id, url: `${url}#${id}`, author, body, body_html: html(body), created_at, updated_at: created_at, is_edited: false, is_mine: mine, can_edit: mine, can_delete: mine, reactions };
  }
  private find(repo: string, number: number): Stored { return need(this.items.find((x) => x.number === number && x.repo.toLowerCase() === repo.toLowerCase())); }
  private repo(name: string): Repo { return need(this.repos.find((r) => r.name.toLowerCase() === name.toLowerCase())); }
  private row({ body: _b, reactions: _r, is_locked: _l, task_id: _t, comments, id: _i, ...item }: Stored): GithubItem { return { ...item, comment_count: comments.length }; }
  private detail(x: Stored): GithubDetail {
    const change = !x.is_pr && this.repo(x.repo).can_triage;
    const comment = !x.is_locked || this.repo(x.repo).can_triage;
    const close = !x.is_pr && (change || x.author === ME);
    const from = Math.max(0, x.comments.length - COMMENTS);
    return {
      ...x, body_html: html(x.body), comment_count: x.comments.length, comments: x.comments.slice(from), older_cursor: from ? String(from) : null,
      can: { comment, react: !x.is_locked, close: close && x.state === 'open', reopen: close && x.state === 'closed', label: change, assign: change },
      task_id: x.task_id && this.server.store.get('task', x.task_id) ? x.task_id : null,
    };
  }

  private list(q: URLSearchParams) {
    const [filter, type, state, text] = [q.get('filter'), q.get('type') ?? 'issue', q.get('state') ?? 'open', (q.get('q') ?? '').toLowerCase()];
    const repo = filter === 'repo' ? this.repo(q.get('repo') ?? '').name : null;
    const items = this.items.filter((x) => (x.state === 'open') === (state === 'open') && `${x.title}\n${x.body}`.toLowerCase().includes(text) && (
      repo ? x.repo === repo && x.is_pr === (type === 'pr') : filter === 'pulls' ? x.is_pr : !x.is_pr && (
        filter === 'assigned' ? x.assignees.includes(ME) : filter === 'created' ? x.author === ME : [x.body, ...x.comments.map((c) => c.body)].some((b) => b.includes(`@${ME}`)))
    )).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1)).map((x) => this.row(x));
    return { items, total: items.length, next_cursor: null };
  }

  private change(x: Stored, p: GithubItemPatch): GithubDetail {
    if (x.is_pr) throw new DemoError(400, 'invalid');
    if (p.state) Object.assign(x, { state: p.state, state_reason: p.state === 'closed' ? p.state_reason ?? 'completed' : null });
    const known = this.repo(x.repo).labels;
    x.labels = [...x.labels.filter((l) => !p.remove_labels?.includes(l.name)), ...known.filter((l) => p.add_labels?.includes(l.name))];
    x.assignees = [...x.assignees.filter((a) => !p.remove_assignees?.includes(a)), ...p.add_assignees ?? []];
    x.updated_at = new Date().toISOString();
    if (p.state === 'closed' && x.task_id && this.server.store.get('task', x.task_id)?.checked === false) {
      this.server.run({ uuid: crypto.randomUUID(), type: 'task_complete', args: { id: x.task_id, forever: true } });
    }
    return this.detail(x);
  }

  private create({ repo: name, title, body = '', labels = [], assignees = [] }: GithubNewIssue) {
    const repo = this.repo(name);
    if (!title.trim() || title.length > GITHUB_LIMITS.title) throw new DemoError(422, 'github_rejected');
    const number = Math.max(0, ...this.items.filter((x) => x.repo === repo.name).map((x) => x.number)) + 1;
    const now = new Date().toISOString();
    this.items.push({
      id: `item-${++this.count}`, repo: repo.name, number, title, url: `https://github.com/${repo.name}/issues/${number}`, is_pr: false, state: 'open', state_reason: null, is_draft: false, author: ME,
      labels: repo.labels.filter((l) => labels.includes(l.name)), assignees, body, reactions: [], is_locked: false, task_id: null, created_at: now, updated_at: now, comments: [],
    });
    return { repo: repo.name, number };
  }

  private react({ subject_id, content, on }: { subject_id: string; content: GithubReaction; on: boolean }) {
    const subject = need([...this.items, ...this.items.flatMap((x) => x.comments)].find((x) => x.id === subject_id));
    if (!(content in GITHUB_REACTIONS)) throw new DemoError(400, 'invalid');
    const old = subject.reactions.find((r) => r.content === content) ?? { content, count: 0, mine: false };
    const next = { content, mine: on, count: old.count + Number(on) - Number(old.mine) };
    subject.reactions = [...subject.reactions.filter((r) => r.content !== content), ...(next.count ? [next] : [])];
    return { reactions: subject.reactions };
  }

  private connect(method: 'oauth' | 'token'): GithubStatus {
    return this.status = { ...this.status, connected: true, needs_reconnect: false, login: ME, method };
  }

  handle(method: string, path: string, q: URLSearchParams, body: unknown): unknown {
    const [, , area, a = '', b = '', c = '', d] = path.split('/');
    const text = (q.get('q') ?? '').toLowerCase();
    switch (`${method} ${path}`) {
      case 'GET /github': return this.status;
      case 'DELETE /github': this.status = { ...this.status, connected: false, login: null, method: null, repos: [] }; return undefined;
      case 'POST /github/token': return this.connect('token');
      case 'POST /github/device': this.polls = 0; return { user_code: 'DEMO-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 2 };
      case 'POST /github/device/poll': return ++this.polls < 3 ? { state: 'pending', interval: 2 } : { state: 'connected', status: this.connect('oauth') };
    }
    if (!this.status.connected) throw new DemoError(409, 'github_not_connected');
    switch (`${method} ${path}`) {
      case 'GET /github/repos': return { results: this.repos.filter((r) => r.name.toLowerCase().includes(text)).map(({ name, description, is_private }) => ({ name, description, is_private })) };
      case 'PUT /github/repos': {
        const { repos } = body as { repos: string[] };
        if (repos.length > GITHUB_LIMITS.repos || !repos.every((r) => GITHUB_REPO.test(r))) throw new DemoError(400, 'invalid');
        return this.status = { ...this.status, repos: repos.map((r) => this.repo(r).name) };
      }
      case 'GET /github/items': return this.list(q);
      case 'POST /github/items': return this.create(body as GithubNewIssue);
      case 'POST /github/reactions': return this.react(body as Parameters<DemoGithub['react']>[0]);
      case 'GET /github/unread': return { supported: true, count: this.unread.length, has_more: false, items: this.unread };
      case 'POST /github/preview': return { html: html((body as GithubPreview).text) };
      case 'POST /github/comments': {
        const { subject_id, body: written } = body as { subject_id: string; body: string };
        const item = need(this.items.find((x) => x.id === subject_id));
        const comment = this.comment(item.url, ME, written, new Date().toISOString());
        item.comments = [...item.comments, comment];
        item.updated_at = comment.created_at;
        return comment;
      }
    }
    if (area === 'unread' && b === 'read' && method === 'POST') { this.unread = this.unread.filter((x) => x.thread_id !== a); return undefined; }
    if (area === 'repos' && method === 'GET') {
      const { name, can_triage, labels } = this.repo(`${a}/${b}`);
      if (c === 'people') return { results: this.people.filter((p) => `${p.login} ${p.name}`.toLowerCase().includes(text)) };
      if (!c) return { name, can_create: true, can_triage, labels };
    }
    if (area === 'comments') {
      const item = need(this.items.find((x) => x.comments.some((y) => y.id === a)));
      const old = item.comments.find((y) => y.id === a)!;
      if (!old.is_mine) throw new DemoError(403, 'github_forbidden');
      if (method === 'DELETE') { item.comments = item.comments.filter((y) => y !== old); return undefined; }
      if (method === 'PATCH') {
        const { body: written } = body as { body: string };
        const next = { ...old, body: written, body_html: html(written), is_edited: true, updated_at: new Date().toISOString() };
        item.comments = item.comments.map((y) => (y === old ? next : y));
        return next;
      }
    }
    if (area === 'items') {
      const item = this.find(`${a}/${b}`, Number(c));
      if (!d && method === 'GET') return this.detail(item);
      if (!d && method === 'PATCH') return this.change(item, body as GithubItemPatch);
      if (d === 'comments' && method === 'GET') {
        const end = Number(q.get('cursor') ?? item.comments.length);
        const from = Math.max(0, end - COMMENTS);
        return { comments: item.comments.slice(from, end), older_cursor: from ? String(from) : null };
      }
      if (d === 'task' && method === 'POST') {
        if (item.is_pr) throw new DemoError(400, 'invalid');
        const { task_id } = this.detail(item);
        if (task_id) return { task_id };
        item.task_id = crypto.randomUUID();
        this.server.run({ uuid: crypto.randomUUID(), type: 'task_add', args: { id: item.task_id, content: item.title, description: item.url } });
        return { task_id: item.task_id };
      }
    }
    throw missing();
  }
}
