import type { ID } from '@dumpit/shared';
import type { AppContext } from '../../context.ts';
import { ApiError, notFound } from '../../errors.ts';

const TIMEOUT_MS = 120_000; // local models are slow
const MAX_ANSWER_BYTES = 2 * 1024 * 1024;
const MAX_PARALLEL = 2;

export const canChat = ({ config }: AppContext) => Boolean(config.aiBaseUrl && config.aiModel);
export const canTranscribe = ({ config }: AppContext) => Boolean(config.aiBaseUrl && config.aiTranscribeModel);

export type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } } | { type: 'file'; file: { filename: string; file_data: string } };
export interface Message { role: 'system' | 'user' | 'assistant'; content: string | Part[] }

const running = new WeakMap<AppContext, Map<ID, number>>();

/** Checks that the user may use the AI now and limits parallel requests and time. */
export async function withAi<T>(app: AppContext, user_id: ID, available: boolean, work: (signal: AbortSignal) => Promise<T>, closed?: AbortSignal): Promise<T> {
  if (!available) throw notFound('AI');
  if (!app.store.get('user_settings', user_id)!.ai_enabled) throw new ApiError('forbidden', 'AI features are switched off in your settings');
  const counts = running.get(app) ?? new Map<ID, number>();
  running.set(app, counts);
  const count = counts.get(user_id) ?? 0;
  if (count >= MAX_PARALLEL) throw new ApiError('rate_limited', 'Please wait for the running AI requests');
  counts.set(user_id, count + 1);
  try {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    return await work(closed ? AbortSignal.any([timeout, closed]) : timeout);
  } finally {
    const left = counts.get(user_id)! - 1;
    if (left) counts.set(user_id, left);
    else counts.delete(user_id);
  }
}

class Refused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`The AI server answered with status ${status}`);
    this.status = status;
  }
}

async function post(app: AppContext, path: string, body: FormData | object, signal: AbortSignal): Promise<unknown> {
  const { aiBaseUrl, aiApiKey } = app.config;
  const form = body instanceof FormData;
  try {
    const res = await fetch(`${aiBaseUrl}${path}`, {
      method: 'POST', signal, body: form ? body : JSON.stringify(body),
      headers: { ...(aiApiKey && { authorization: `Bearer ${aiApiKey}` }), ...(!form && { 'content-type': 'application/json' }) },
    });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body ?? []) {
      if ((size += chunk.length) > MAX_ANSWER_BYTES) throw new Error('Answer too large');
      chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString();
    if (!res.ok) {
      app.log.warn({ status: res.status, answer: text.slice(0, 300) }, 'AI request refused');
      throw new Refused(res.status);
    }
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof Refused) throw error;
    app.log.warn(error, 'AI request failed');
    throw new ApiError('ai_unavailable', signal.aborted ? 'The AI took too long' : 'The AI server cannot be reached or gave no valid answer');
  }
}

async function chat(app: AppContext, messages: Message[], signal: AbortSignal, json = true): Promise<string> {
  try {
    const answer = await post(app, '/chat/completions', { model: app.config.aiModel, messages, stream: false, ...(json && { response_format: { type: 'json_object' } }) }, signal);
    const content = (answer as { choices?: { message?: { content?: unknown } }[] } | null)?.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content : '';
  } catch (error) {
    // Some servers know no JSON mode.
    if (json && error instanceof Refused && error.status === 400) return chat(app, messages, signal, false);
    throw error;
  }
}

/** Models like to add thoughts, code fences and explanations, and forget to double the backslash of an escaped character. */
export function parseLoosely(answer: string): unknown {
  const text = answer.replace(/^[\s\S]*<\/think>/, '');
  const start = text.search(/[[{]/);
  const cut = start < 0 ? '' : text.slice(start, Math.max(text.lastIndexOf('}'), text.lastIndexOf(']')) + 1);
  for (const candidate of [text, cut, cut.replace(/\\(?:\\|(?!["/bfnrtu]))/g, '\\\\')]) {
    try {
      return JSON.parse(candidate);
    } catch { /* next one */ }
  }
  throw new Error('The answer is not valid JSON');
}

/** `check` turns the answer into the result or throws. The model gets one chance to correct itself. */
export async function ask<T>(app: AppContext, messages: Message[], signal: AbortSignal, check: (value: unknown) => T): Promise<T> {
  try {
    const first = await chat(app, messages, signal);
    try {
      return check(parseLoosely(first));
    } catch (error) {
      messages = [...messages, { role: 'assistant', content: first || '{}' }, { role: 'user', content: `This answer cannot be used: ${(error as Error).message}. Answer again with the corrected JSON object only.` }];
    }
    const second = await chat(app, messages, signal);
    try {
      return check(parseLoosely(second));
    } catch {
      throw new ApiError('ai_failed', 'The AI gave no usable answer. Please try other words');
    }
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    const attachment = messages.some((m) => typeof m.content !== 'string');
    if (attachment && [400, 413, 415, 422, 500].includes(error.status)) throw new ApiError('unsupported', 'The AI model of this server cannot read this kind of file');
    throw new ApiError('ai_unavailable', error.message);
  }
}

export async function transcribe(app: AppContext, audio: Buffer, extension: string, mime: string, lang: string | undefined, signal: AbortSignal): Promise<string> {
  const form = new FormData();
  form.set('model', app.config.aiTranscribeModel!);
  form.set('response_format', 'json');
  if (lang) form.set('language', lang);
  form.set('file', new Blob([new Uint8Array(audio)], { type: mime }), `audio.${extension}`);
  try {
    const { text } = ((await post(app, '/audio/transcriptions', form, signal)) ?? {}) as { text?: unknown };
    if (typeof text !== 'string') throw new ApiError('ai_failed', 'The AI gave no usable answer');
    return text.trim();
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    if ([400, 415, 422].includes(error.status)) throw new ApiError('unsupported', 'The AI server cannot read this recording');
    throw new ApiError('ai_unavailable', error.message);
  }
}
