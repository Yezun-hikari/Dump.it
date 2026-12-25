import { useEffect, useRef, useState } from 'react';
import { getLang, t } from '../../i18n/index.ts';
import { toast } from '../../lib/toast.ts';
import { IconButton } from '../../ui/index.ts';

/** The part of the Web Speech API that is used; TypeScript does not know it. */
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
}
const Speech = () => {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canDictate = () => window.isSecureContext && !!Speech();

/** Speech to text by the browser, for servers without AI. */
export function Dictation({ autoStart, onText }: { autoStart: boolean; onText(text: string): void }) {
  const [on, setOn] = useState(false);
  const [interim, setInterim] = useState('');
  const recognition = useRef<Recognition | null>(null);
  const latest = useRef(onText);
  useEffect(() => { latest.current = onText; });
  const start = () => {
    const r = new (Speech()!)();
    r.lang = getLang() === 'de' ? 'de-DE' : navigator.language.startsWith('en') ? navigator.language : 'en-US';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let open = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const said = e.results[i]![0]!.transcript;
        if (e.results[i]!.isFinal) latest.current(said.trim());
        else open += said;
      }
      setInterim(open);
    };
    r.onerror = ({ error }) => { if (error !== 'aborted' && error !== 'no-speech') toast(t(error === 'not-allowed' ? 'quickadd.mic_denied' : 'quickadd.dictate_failed'), { kind: 'error' }); };
    r.onend = () => { setOn(false); setInterim(''); };
    recognition.current = r;
    r.start();
    setOn(true);
  };
  useEffect(() => {
    if (autoStart) start();
    return () => recognition.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens
  }, []);
  return (
    <span className="dictation">
      {on && <span role="status" className="hint">{interim || t('quickadd.ramble_listening')}</span>}
      <IconButton icon="microphone" className={on ? 'on' : ''} aria-pressed={on} label={t(on ? 'quickadd.dictate_stop' : 'quickadd.dictate')} title={t('quickadd.dictate_hint')} onClick={() => (on ? recognition.current!.stop() : start())} />
    </span>
  );
}
