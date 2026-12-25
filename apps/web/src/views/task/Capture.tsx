import { useEffect, useRef, useState, type RefObject } from 'react';
import type { ID, Task } from '@dumpit/shared';
import { getLang, hasMessage, t } from '../../i18n/index.ts';
import { api, ApiError } from '../../lib/api.ts';
import { useFeatures } from '../../lib/features.ts';
import { dispatch, errorText, useInbox, useSettings } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { viewInfo } from '../../lib/views.ts';
import { Button, FormError, Icon, IconButton, Spinner, Textarea } from '../../ui/index.ts';
import { Chip, type AttributeId } from './Chips.tsx';
import { addCommands, fullDefaults, type TaskFields } from './logic.ts';
import { audioFile, audioType, micProblem } from './media.tsx';
import type { TaskDefaults } from './types.ts';

/** What the AI of the server can do for this user; everything false while unknown, offline or switched off. */
export function useAi(): { ready: boolean; capture: boolean; voice: boolean } {
  const { ai_enabled } = useSettings();
  const features = useFeatures();
  const capture = ai_enabled && !!features?.ai;
  return { ready: features !== undefined, capture, voice: capture && !!features?.ai_transcribe };
}

/** Suggestion of the server, see docs/API-ASSISTANT.md. `no_date`: the user removed the date of the view. */
interface TaskDraft extends Pick<Task, 'content' | 'description' | 'due' | 'deadline' | 'duration' | 'labels' | 'priority' | 'assignee_id'> {
  project_id: ID | null; section_id: ID | null; unresolved: Record<string, string>; no_date?: boolean;
}
const AI_TIMEOUT = 130_000;
const aiError = (e: unknown) => {
  const key = `quickadd.error_${e instanceof ApiError ? e.code : ''}`;
  return hasMessage(key) ? t(key) : e instanceof ApiError && e.status === 413 ? t('quickadd.error_limit') : errorText(e);
};

function fieldsOf(d: TaskDraft, base: TaskFields): TaskFields {
  return {
    due: d.due ?? (d.no_date ? null : base.due), duration: d.duration ?? base.duration, deadline: d.deadline, priority: d.priority, labels: [...new Set([...base.labels, ...d.labels])],
    project: d.project_id ? { project_id: d.project_id, section_id: d.section_id } : base.project, assignee_id: d.assignee_id, reminders: [],
  };
}
function patchOf(patch: Partial<TaskFields>): Partial<TaskDraft> {
  const { project, reminders: _, ...rest } = patch;
  return { ...rest, ...(project ?? {}), ...('due' in patch && { no_date: !patch.due }) };
}

const SHOWN: AttributeId[] = ['project', 'date', 'deadline', 'priority', 'labels', 'assignee'];
function Drafts({ drafts, base, onChange }: { drafts: TaskDraft[]; base: TaskFields; onChange(next: TaskDraft[]): void }) {
  const edit = (i: number, patch: Partial<TaskDraft>) => onChange(drafts.map((d, n) => (n === i ? { ...d, ...patch } : d)));
  return (
    <section aria-label={t('quickadd.drafts')}>
      <ul className="drafts" aria-live="polite">
        {drafts.map((d, i) => {
          const value = fieldsOf(d, base);
          const open = Object.values(d.unresolved ?? {});
          return (
            <li key={i}>
              <div className="draft-head">
                <input className="input" value={d.content} maxLength={500} aria-label={t('quickadd.content')} onChange={(e) => edit(i, { content: e.target.value })} />
                <IconButton icon="trash" size={18} label={t('quickadd.draft_remove', { name: d.content })} onClick={() => onChange(drafts.filter((_, n) => n !== i))} />
              </div>
              {d.description && <p className="hint">{d.description}</p>}
              <div className="pills">
                {SHOWN.filter((id) => id !== 'assignee' || d.assignee_id).map((id) => <Chip key={id} id={id} value={value} label={false} onChange={(p) => edit(i, patchOf(p))} />)}
              </div>
              {open.length > 0 && <p className="hint warn"><Icon name="warning" size={14} /> {t('quickadd.unresolved', { list: open.join(', ') })}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface CaptureProps { defaults: TaskDefaults; pending: RefObject<number>; onBack(): void; onClose(): void }

function useDrafts(defaults: TaskDefaults, pending: RefObject<number>) {
  const inbox = useInbox();
  const base = fullDefaults(defaults, inbox?.id ?? '');
  const [drafts, setDrafts] = useState<TaskDraft[]>([]);
  const ready = drafts.filter((d) => d.content.trim());
  useEffect(() => { pending.current = ready.length; });
  /** Nothing was saved before this. */
  const save = (): boolean => {
    const { store, user_id } = getClient();
    // One after the other, because a label that is new in two tasks must only be created once.
    for (const d of ready) {
      const f = fieldsOf(d, base);
      if (!dispatch(addCommands(crypto.randomUUID(), { ...f, content: d.content.trim() }, d.description, {}, store, user_id))) return false;
    }
    toast(t('quickadd.added', { project: [...new Set(ready.map((d) => viewInfo(`project:${fieldsOf(d, base).project.project_id}`).title))].join(', ') }));
    return true;
  };
  return { base, drafts, setDrafts, save, count: ready.length };
}

// ---------- speaking ----------
/** Cuts the recording into pieces at pauses, because only complete recordings can be transcribed. */
async function listen(onPiece: (file: File) => void, onLevel: (level: number) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const audio = new AudioContext();
  const analyser = audio.createAnalyser();
  audio.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const mimeType = audioType();
  let recorder: MediaRecorder, started = 0, heard = false, quiet = 0;
  const begin = () => {
    const parts: Blob[] = [];
    const r = new MediaRecorder(stream, mimeType ? { mimeType } : {});
    started = Date.now();
    heard = false;
    quiet = Date.now();
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    r.start();
    recorder = r;
    return parts;
  };
  let parts = begin();
  const cut = (last: boolean) => {
    const [r, collected, useful] = [recorder, parts, heard];
    r.onstop = () => { if (useful) onPiece(audioFile(collected, r.mimeType, 'speech')); if (last) stream.getTracks().forEach((x) => x.stop()); };
    r.stop();
    if (!last) parts = begin();
  };
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const level = Math.sqrt(samples.reduce((n, x) => n + x * x, 0) / samples.length);
    onLevel(Math.min(1, level * 8));
    const now = Date.now();
    if (level > 0.012) { heard = true; quiet = now; }
    const length = now - started;
    if ((heard && length > 3000 && now - quiet > 700) || length > 20_000) cut(false);
  }, 100);
  return () => { clearInterval(timer); void audio.close(); cut(true); };
}

export function Ramble({ defaults, pending, onBack, onClose }: CaptureProps) {
  const { base, drafts, setDrafts, save, count } = useDrafts(defaults, pending);
  const [error, setError] = useState(micProblem);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [level, setLevel] = useState(0);
  const [transcript, setTranscript] = useState('');
  const state = useRef({ pieces: [] as File[], transcript: '', done: '', drafts, running: false, open: true, stop: null as (() => void) | null });
  useEffect(() => { state.current.drafts = drafts; }, [drafts]);
  const unavailable = micProblem() !== null;

  /** One request at a time. After an error everything that was not processed waits for "Try again". */
  const work = async () => {
    const s = state.current;
    if (s.running) return;
    s.running = true;
    setBusy(true);
    setError(null);
    const lang = getLang();
    try {
      while (s.open && (s.pieces.length || s.transcript !== s.done)) {
        if (s.pieces.length) {
          const form = new FormData();
          form.append('file', s.pieces[0]!, s.pieces[0]!.name);
          const { text } = await api.post<{ text: string }>('/ai/transcribe', form, AI_TIMEOUT);
          s.pieces.shift();
          s.transcript = `${s.transcript} ${text.trim()}`.trim().slice(-25_000);
          setTranscript(s.transcript);
          continue;
        }
        const [sent, heard] = [s.drafts, s.transcript];
        const { tasks } = await api.post<{ tasks: TaskDraft[] }>('/ai/capture', { transcript: heard, tasks: sent.map(({ no_date: _, ...d }) => d), lang }, AI_TIMEOUT);
        if (s.drafts !== sent) continue; // edited by hand in the meantime: ask again with the changes
        s.done = heard;
        s.drafts = tasks;
        setDrafts(tasks);
      }
    } catch (e) { if (s.open) setError(aiError(e)); }
    s.running = false;
    if (s.open) setBusy(false);
  };
  const start = async () => {
    setError(null);
    try {
      const stop = await listen((file) => { if (state.current.open) { state.current.pieces.push(file); void work(); } }, setLevel);
      if (!state.current.open) return stop();
      state.current.stop = stop;
      setOn(true);
    } catch { setError(t('quickadd.mic_denied')); }
  };
  const stop = () => { state.current.stop?.(); state.current.stop = null; setOn(false); };
  useEffect(() => {
    const s = state.current;
    s.open = true;
    if (!unavailable) void start();
    return () => { s.open = false; s.stop?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);

  return (
    <div className="capture">
      <p className="hint">{t('quickadd.ramble_text')}</p>
      <div className="ramble-control">
        <button type="button" className={`record ${on ? 'on' : ''}`} style={{ ['--level' as string]: on ? level : 0 }} disabled={unavailable} aria-pressed={on} aria-label={t(on ? 'quickadd.ramble_stop' : 'quickadd.ramble_start')} onClick={() => { if (on) stop(); else void start(); }}>
          <Icon name="microphone" size={26} />
        </button>
        <span role="status">{busy ? t('quickadd.ramble_working') : on ? t('quickadd.ramble_listening') : t('quickadd.ramble_start')}</span>
        {busy && <Spinner />}
      </div>
      <FormError>{error}</FormError>
      {error && !unavailable && !busy && (state.current.pieces.length > 0 || state.current.transcript !== state.current.done) && <Button icon="sync" onClick={() => { void work(); }}>{t('common.retry')}</Button>}
      {transcript && <details><summary>{t('quickadd.ramble_transcript')}</summary><p>{transcript}</p></details>}
      <Drafts drafts={drafts} base={base} onChange={setDrafts} />
      <footer>
        <Button variant="ghost" onClick={onBack}>{t('quickadd.back')}</Button>
        <Button variant="primary" disabled={!count || busy} onClick={() => { stop(); if (save()) onClose(); }}>{t('quickadd.add_many', { n: count })}</Button>
      </footer>
    </div>
  );
}

// ---------- text, image, file ----------
export function Extract({ defaults, pending, onBack, onClose }: CaptureProps) {
  const { base, drafts, setDrafts, save, count } = useDrafts(defaults, pending);
  const [text, setText] = useState('');
  const [instructions, setInstructions] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      let body: unknown = { text, lang: getLang(), ...(instructions.trim() && { instructions }) };
      if (file) {
        const form = new FormData();
        form.append('file', file, file.name);
        form.append('lang', getLang());
        if (instructions.trim()) form.append('instructions', instructions);
        body = form;
      }
      const { tasks } = await api.post<{ tasks: TaskDraft[] }>('/ai/capture', body, AI_TIMEOUT);
      if (!open.current) return;
      setDrafts(tasks);
      if (!tasks.length) setError(t('quickadd.extract_none'));
    } catch (e) { if (open.current) setError(aiError(e)); }
    if (open.current) setBusy(false);
  };
  return (
    <div className="capture">
      <Textarea label={t('quickadd.extract_text')} rows={6} maxLength={25_000} value={text} disabled={!!file} placeholder={t('quickadd.extract_text_placeholder')} data-autofocus onChange={(e) => setText(e.target.value)} />
      <div className="field">
        <label htmlFor="extract-file">{t('quickadd.extract_file')}</label>
        <input id="extract-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain,text/markdown,.md,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>
      <Textarea label={t('quickadd.extract_instructions')} rows={2} maxLength={2000} value={instructions} placeholder={t('quickadd.extract_instructions_placeholder')} onChange={(e) => setInstructions(e.target.value)} />
      <Button icon="sparkles" busy={busy} disabled={!file && !text.trim()} onClick={() => { void run(); }}>{t('quickadd.extract_run')}</Button>
      <FormError>{error}</FormError>
      <Drafts drafts={drafts} base={base} onChange={setDrafts} />
      <footer>
        <Button variant="ghost" onClick={onBack}>{t('quickadd.back')}</Button>
        <Button variant="primary" disabled={!count || busy} onClick={() => { if (save()) onClose(); }}>{t('quickadd.add_many', { n: count })}</Button>
      </footer>
    </div>
  );
}
