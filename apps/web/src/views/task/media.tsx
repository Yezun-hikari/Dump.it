import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import type { FileRef } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { uploadFile } from '../../lib/api.ts';
import { useFileUrl, usePictureUrl } from '../../lib/files.ts';
import { errorText } from '../../lib/hooks.ts';
import { platform } from '../../lib/platform.ts';
import { Button, Dialog, Icon, IconButton } from '../../ui/index.ts';

// ---------- uploads ----------
/** A chosen file. It is uploaded at once, so that sending is instant; the server forgets files that are never used. */
export interface Upload { key: string; name: string; progress: number; ref: FileRef | null; error: string | null }
interface Running { file: File; duration_s?: number; abort: AbortController }

export function useUploads(initial: FileRef[] = []) {
  const [items, setItems] = useState<Upload[]>(() => initial.map((ref) => ({ key: ref.id, name: ref.name, progress: 1, ref, error: null })));
  const running = useRef(new Map<string, Running>());
  useEffect(() => { const all = running.current; return () => all.forEach((r) => r.abort.abort()); }, []);
  const patch = (key: string, next: Partial<Upload>) => setItems((list) => list.map((x) => (x.key === key ? { ...x, ...next } : x)));

  const start = useCallback((key: string) => {
    const job = running.current.get(key)!;
    job.abort = new AbortController();
    patch(key, { progress: 0, error: null });
    uploadFile<FileRef>('/files', job.file, { signal: job.abort.signal, onProgress: (progress) => patch(key, { progress }) }).then(
      (r) => patch(key, { progress: 1, ref: { id: r.id, name: r.name, size: r.size, mime: r.mime, ...(job.duration_s !== undefined && { duration_s: job.duration_s }) } }),
      (e: { code?: string }) => { if (e.code !== 'aborted') patch(key, { error: e.code === 'limit' ? t('quickadd.error_limit') : errorText(e) }); },
    );
  }, []);
  const add = useCallback((files: Iterable<File>, duration_s?: number) => {
    for (const file of files) {
      const key = crypto.randomUUID();
      running.current.set(key, { file, duration_s, abort: new AbortController() });
      setItems((list) => [...list, { key, name: file.name, progress: 0, ref: null, error: null }]);
      start(key);
    }
  }, [start]);
  const remove = (key: string) => { running.current.get(key)?.abort.abort(); running.current.delete(key); setItems((list) => list.filter((x) => x.key !== key)); };
  const reset = useCallback((refs: FileRef[] = []) => { running.current.clear(); setItems(refs.map((ref) => ({ key: ref.id, name: ref.name, progress: 1, ref, error: null }))); }, []);
  return { items, add, remove, reset, retry: start, refs: items.flatMap((x) => x.ref ?? []), ready: items.every((x) => x.ref) };
}
export type Uploads = ReturnType<typeof useUploads>;

export function UploadList({ uploads }: { uploads: Uploads }) {
  if (!uploads.items.length) return null;
  return (
    <ul className="uploads">
      {uploads.items.map((x) => (
        <li key={x.key} className={x.error ? 'failed' : undefined}>
          <Icon name="attach" size={16} />
          <span>
            {x.name}
            {x.error && <small role="alert">{t('quickadd.upload_failed', { name: x.name })} {x.error}</small>}
            {!x.ref && !x.error && <progress value={x.progress} aria-label={t('quickadd.upload_running', { name: x.name, percent: Math.round(x.progress * 100) })} />}
          </span>
          {x.error && <Button variant="ghost" onClick={() => uploads.retry(x.key)}>{t('common.retry')}</Button>}
          <IconButton icon="close" size={16} label={t('quickadd.upload_remove', { name: x.name })} onClick={() => uploads.remove(x.key)} />
        </li>
      ))}
    </ul>
  );
}
export function FileButton({ onFiles, className = 'icon-btn', children }: { onFiles(files: File[]): void; className?: string; children?: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={input} type="file" multiple hidden onChange={(e) => { onFiles([...e.target.files!]); e.target.value = ''; }} />
      <button type="button" className={className} aria-label={t('quickadd.attach')} data-tip={t('quickadd.attach')} onClick={() => input.current!.click()}><Icon name="attach" size={18} />{children}</button>
      {platform.kind === 'android' && ( // its file picker does not offer the camera
        <>
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFiles([...e.target.files!]); e.target.value = ''; }} />
          <button type="button" className="icon-btn" aria-label={t('quickadd.photo')} onClick={() => camera.current!.click()}><Icon name="camera" size={18} /></button>
        </>
      )}
    </>
  );
}
/** Files by paste and drop for the element around a text field. */
export const fileTarget = (add: (files: File[]) => void) => ({
  onPaste: (e: ClipboardEvent) => { if (e.clipboardData.files.length) { e.preventDefault(); add([...e.clipboardData.files]); } },
  onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); },
  onDrop: (e: DragEvent) => { if (e.dataTransfer.files.length) { e.preventDefault(); add([...e.dataTransfer.files]); } },
});

// ---------- showing files ----------
export function sizeText(bytes: number, lang: string): string {
  const [n, unit] = bytes < 1e6 ? [Math.max(0.1, bytes / 1e3), 'KB'] : [bytes / 1e6, 'MB'];
  return `${n.toLocaleString(lang, { maximumFractionDigits: n < 10 ? 1 : 0 })} ${unit}`;
}
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Preview of an attachment. The address contains a token for this file that works for a short time. */
export function FileView({ file }: { file: FileRef }) {
  const [large, setLarge] = useState(false);
  // Android may refuse the address (see usePictureUrl). Only then the picture is fetched, because that loads all of it at once.
  const [blocked, setBlocked] = useState(false);
  const [broken, setBroken] = useState(false);
  const kind = file.mime.split('/')[0];
  const image = kind === 'image' && !/svg/.test(file.mime) && !broken;
  const url = useFileUrl(file.id);
  const fetched = usePictureUrl(blocked ? file.id : null);
  const picture = blocked ? fetched : url;
  const details = [sizeText(file.size, document.documentElement.lang), file.duration_s !== undefined && clock(file.duration_s)].filter(Boolean).join(' · ');
  if (image && picture) {
    return (
      <>
        <button type="button" className="file-image" aria-label={t('detail.file_open', { name: file.name })} onClick={() => setLarge(true)}><img src={picture} alt={t('detail.file_image', { name: file.name })} loading="lazy" onError={() => (platform.kind === 'android' && !blocked ? setBlocked(true) : setBroken(true))} /></button>
        {large && <Dialog title={file.name} size="full" className="file-large" onClose={() => setLarge(false)}><img src={picture} alt={t('detail.file_image', { name: file.name })} /></Dialog>}
      </>
    );
  }
  return (
    <div className="file">
      <a className="file-link" href={url ?? undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!url} onClick={(e) => { if (platform.native && url) { e.preventDefault(); platform.openExternal(new URL(url, location.href).href); } }}>
        <Icon name={kind === 'audio' ? 'microphone' : kind === 'video' ? 'video' : 'document'} size={20} />
        <span>{file.name}<small>{details}{!url && ` · ${t('detail.file_missing')}`}</small></span>
        <Icon name="external" size={16} />
      </a>
      {url && kind === 'audio' && <audio controls preload="metadata" src={url} aria-label={file.name} />}
      {url && kind === 'video' && <video controls preload="metadata" src={url} aria-label={file.name} />}
    </div>
  );
}

// ---------- microphone ----------
/** Why recording is impossible here, or null. */
export function micProblem(): string | null {
  if (!window.isSecureContext) return t('quickadd.mic_insecure');
  return typeof MediaRecorder !== 'undefined' && navigator.mediaDevices ? null : t('quickadd.mic_unsupported');
}
export const audioType = () => ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
export const audioFile = (parts: Blob[], type: string, name: string) => {
  const mime = type.split(';')[0]!;
  return new File(parts, `${name}.${{ 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' }[mime] ?? 'webm'}`, { type: mime });
};

export function VoiceDialog({ onRecorded, onClose }: { onRecorded(file: File, duration_s: number): void; onClose(): void }) {
  const [error, setError] = useState(micProblem);
  const [state, setState] = useState<'idle' | 'recording' | 'done'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState<{ file: File; url: string } | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; const r = recorder.current; if (r?.state === 'recording') r.stop(); r?.stream.getTracks().forEach((x) => x.stop()); };
  }, []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  useEffect(() => {
    if (state !== 'recording') return;
    const from = Date.now();
    const timer = setInterval(() => setSeconds((Date.now() - from) / 1000), 200);
    return () => clearInterval(timer);
  }, [state]);

  const start = async () => {
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return setError(t('quickadd.mic_denied')); }
    const stop = () => stream.getTracks().forEach((x) => x.stop());
    if (!open.current) return stop();
    const parts: Blob[] = [];
    const r = new MediaRecorder(stream, { mimeType: audioType() || undefined });
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    r.onstop = () => {
      stop();
      if (!open.current) return;
      const file = audioFile(parts, r.mimeType, `${t('detail.record_name')} ${new Date().toLocaleString('sv').slice(0, 16).replace(':', '-')}`);
      setResult({ file, url: URL.createObjectURL(file) });
      setState('done');
    };
    recorder.current = r;
    setError(null);
    setResult(null);
    setSeconds(0);
    r.start();
    setState('recording');
  };
  const cannot = error !== null && micProblem() !== null;
  return (
    <Dialog title={t('detail.record')} size="s" onClose={onClose} footer={
      state === 'recording' ? <Button variant="danger" onClick={() => recorder.current!.stop()}>{t('detail.record_stop')}</Button>
        : state === 'done' ? <><Button onClick={() => { void start(); }}>{t('detail.record_again')}</Button><Button variant="primary" onClick={() => { onRecorded(result!.file, Math.round(seconds)); onClose(); }}>{t('detail.record_use')}</Button></>
          : <Button variant="primary" icon="microphone" disabled={cannot} onClick={() => { void start(); }}>{t('detail.record_start')}</Button>
    }>
      {error && <p className="note" role="alert">{error}</p>}
      {state === 'recording' && <p className="recording"><i />{t('detail.record_running', { time: clock(seconds) })}</p>}
      {result && state === 'done' && <audio controls src={result.url} aria-label={result.file.name} />}
    </Dialog>
  );
}
