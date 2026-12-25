import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type Lang, LIMITS, parseFilter } from '@dumpit/shared';
import { ApiError, invalid } from '../../errors.ts';
import { body, oneOf, str } from '../../http.ts';
import { capture, MAX_DRAFTS, MAX_FILE_TEXT, MAX_TEXT, names, type Source, world } from './capture.ts';
import { ask, canChat, canTranscribe, type Message, transcribe, withAi } from './provider.ts';

const MB = 1024 * 1024;
const MAX_FILE = 10 * MB;
const MAX_AUDIO = 25 * MB; // limit of the OpenAI API
const MAX_INSTRUCTIONS = 2000;
const lang = oneOf('de', 'en');

/** Ends the work for a client that has gone. */
function closed(reply: FastifyReply): AbortSignal {
  const controller = new AbortController();
  reply.raw.on('close', () => controller.abort());
  return controller.signal;
}

async function readUpload(req: FastifyRequest, fileSize: number) {
  if (!req.isMultipart()) throw invalid('Send the file as multipart/form-data');
  let file: { data: Buffer; name: string; mime: string } | undefined;
  const fields = new Map<string, string>();
  for await (const part of req.parts({ limits: { files: 1, fileSize, fields: 5, fieldSize: 16_384 } })) {
    if (part.type === 'file') file = { data: await part.toBuffer(), name: part.filename ?? '', mime: part.mimetype };
    else fields.set(part.fieldname, String(part.value));
  }
  if (!file?.data.length) throw invalid('The file is missing or empty');
  const language = fields.get('lang');
  if (language !== undefined && language !== 'de' && language !== 'en') throw invalid('lang must be de or en');
  return { ...file, instructions: fields.get('instructions'), lang: language as Lang | undefined };
}

/** Goes by the content, because name and type come from the client. */
function fileSource(data: Buffer): Pick<Source, 'kind' | 'text' | 'file'> {
  const head = data.toString('latin1', 0, 12);
  const base64 = (mime: string) => `data:${mime};base64,${data.toString('base64')}`;
  const image = head.startsWith('\xff\xd8\xff') ? 'image/jpeg' : head.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png' : /^RIFF.{4}WEBP/s.test(head) ? 'image/webp' : null;
  if (image) return { kind: 'file', file: { type: 'image_url', image_url: { url: base64(image) } } };
  // Without a PDF library the model has to read it itself. Servers that cannot do that refuse, see ask().
  if (head.startsWith('%PDF-')) return { kind: 'file', file: { type: 'file', file: { filename: 'document.pdf', file_data: base64('application/pdf') } } };
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    if (!text.includes('\0')) return { kind: 'text', text };
  } catch { /* not a text */ }
  throw new ApiError('unsupported', 'Only JPEG, PNG, WebP, PDF, Markdown and text files can be read');
}

export function aiRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;

  api.post('/ai/filter', { schema: body({ text: str(1000, 1) }, { lang }) }, async (req, reply) => {
    const b = req.body as { text: string; lang?: Lang };
    return withAi(app, req.user.id, canChat(app), async (signal) => {
      const w = world(app, req.user.id, b.lang);
      const escaped = (items: { name: string }[]) => names(items.map((i) => ({ name: i.name.replace(/[&|,()*\\]/g, '\\$&') })));
      const messages: Message[] = [
        { role: 'system', content: `${FILTER_PROMPT}
Write keywords and dates in ${w.lang === 'de' ? 'German' : 'English'}.
Projects: ${escaped(w.projects)}
Sections: ${escaped(w.sections)}
Labels: ${escaped(w.labels)}
People: ${escaped(w.env.users.filter((u) => u.id !== req.user.id))}` },
        { role: 'user', content: b.text },
      ];
      const query = await ask(app, messages, signal, (value) => {
        const result = (value as { query?: unknown } | null)?.query;
        if (result === null) return null;
        if (typeof result !== 'string' || !result.trim()) throw new Error('"query" must be a text');
        if (result.length > LIMITS.filter_query) throw new Error(`"query" is longer than ${LIMITS.filter_query} characters`);
        parseFilter(result, w.lang);
        return result.trim();
      });
      if (query === null) throw new ApiError('ai_failed', 'This cannot be expressed as a filter');
      return { query, lang: w.lang };
    }, closed(reply));
  });

  api.register(async (scope) => {
    // Another feature may already have registered it for all routes.
    if (!scope.hasContentTypeParser('multipart/form-data')) await scope.register(multipart);

    const draft = { type: 'object', properties: { labels: { type: 'array' }, unresolved: { type: 'object' } } };
    const json = body({}, { text: str(MAX_TEXT, 1), transcript: str(MAX_TEXT, 1), tasks: { type: 'array', maxItems: MAX_DRAFTS, items: draft }, instructions: str(MAX_INSTRUCTIONS), lang }).body;
    scope.post('/ai/capture', { schema: { body: { content: { 'application/json': { schema: json } } } } }, async (req, reply) =>
      withAi(app, req.user.id, canChat(app), async (signal) => {
        if (req.isMultipart()) {
          const { data, instructions, lang: language } = await readUpload(req, MAX_FILE);
          if (instructions && instructions.length > MAX_INSTRUCTIONS) throw invalid(`instructions may have at most ${MAX_INSTRUCTIONS} characters`);
          const source = fileSource(data);
          if (source.text && source.text.length > MAX_FILE_TEXT) throw new ApiError('limit', `Text files may have at most ${MAX_FILE_TEXT} characters`);
          return { tasks: await capture(app, req.user.id, { ...source, ...(instructions && { instructions }) }, signal, language) };
        }
        const { text, transcript, tasks, instructions, lang: language } = (typeof req.body === 'object' && req.body ? req.body : {}) as
          { text?: string; transcript?: string; tasks?: Source['tasks']; instructions?: string; lang?: Lang };
        if ((text === undefined) === (transcript === undefined)) throw invalid('Send either text, transcript or a file');
        if (JSON.stringify(tasks ?? []).length > MAX_FILE_TEXT) throw new ApiError('limit', 'The task list is too long');
        const source: Source = transcript === undefined ? { kind: 'text', text: text! } : { kind: 'transcript', text: transcript, tasks: tasks ?? [] };
        return { tasks: await capture(app, req.user.id, { ...source, ...(instructions && { instructions }) }, signal, language) };
      }, closed(reply)));

    scope.post('/ai/transcribe', async (req, reply) =>
      withAi(app, req.user.id, canTranscribe(app), async (signal) => {
        const { data, name, mime, lang: language } = await readUpload(req, MAX_AUDIO);
        const type = /^(?:audio|video)\/(?:x-)?([\w-]+)/.exec(mime)?.[1];
        if (!type) throw new ApiError('unsupported', 'Only audio files can be transcribed');
        // Whisper servers recognise the format by the extension.
        const extension = /\.(\w{1,5})$/.exec(name)?.[1] ?? type;
        return { text: await transcribe(app, data, extension, mime, language, signal) };
      }, closed(reply)));
  });
}

const FILTER_PROMPT = `You translate a wish in plain language (German or English) into a filter query of a to-do app. The wish only describes tasks to show; do nothing else.
Answer with one JSON object only: {"query": "..."}. If the wish cannot be expressed: {"query": null}.
Operators: & and, | or, ! not, ( ) grouping, "," separate lists. Conditions, English / German:
- a date: today / heute, tomorrow / morgen, next 7 days / nächste 7 Tage, 2026-12-31. It looks at the date, or at the deadline of tasks without date
- overdue / überfällig, no date / kein Datum, no time / keine Zeit, no deadline / keine Deadline, recurring / wiederkehrend
- date: today / Datum: heute; date before: tomorrow / Datum vor: morgen; date after: sunday / Datum nach: Sonntag. The same with deadline: / Deadline:, due: / fällig: and created: / erstellt:. "before" and "after" exclude the day. created before: -30 days / erstellt vor: -30 Tage
- p1 to p4 (p1 is most important, p4 is none)
- @label, #project, ##project with sub-projects, /section; * is a wildcard: @home*. No labels: no labels / keine Etiketten
- search: word / Suche: Wort; subtask / Unteraufgabe; view all / alle anzeigen
- assigned to: me / zugewiesen an: mich; assigned to: others / zugewiesen an: andere; assigned to: Full Name; assigned / zugewiesen; added by: me / hinzugefügt von: mir; shared / geteilt
Not possible: completed tasks, duration, comments, sorting.
Examples: {"query": "(today | overdue) & #Work"}, {"query": "p1 & !assigned to: others"}, {"query": "date after: today & date before: +8 days & !recurring"}
Use names of projects, sections, labels and people exactly as in the lists below, including their backslashes (doubled inside JSON).`;
