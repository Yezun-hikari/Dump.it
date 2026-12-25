import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import type { QuickAddToken } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { useLayer } from '../../lib/layers.ts';
import { keyCaps } from '../../lib/shortcuts.ts';
import { Icon } from '../../ui/index.ts';
import { emojiName, searchEmoji } from './emoji.ts';
import { applyFormat, editField, formatOf, FORMATS, type Format } from './format.ts';
import { emojiAt, splitLines, triggerAt, type Trigger } from './logic.ts';
import { moveOption, optionProps, Options, type Option } from './PickList.tsx';

/** `insert` returns the text that replaces what was typed, including its symbol, or null. */
export type Suggestion = Omit<Option, 'run'> & { insert(): string | null };

/** A text area that grows with its text. `children` = the same text, drawn behind it. */
function GrowingTextarea({ children, ref, className = '', ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { children?: ReactNode; ref?: Ref<HTMLTextAreaElement> }) {
  return (
    <div className={`grow ${className}`}>
      <div aria-hidden="true">{children ?? props.value}{'\u200b'}</div>
      <textarea ref={ref} rows={1} {...props} />
    </div>
  );
}

function Highlighted({ text, tokens }: { text: string; tokens: QuickAddToken[] }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const x of tokens) {
    parts.push(text.slice(at, x.start), <mark key={x.start} data-kind={x.kind}>{x.text}</mark>);
    at = x.end;
  }
  return <>{parts}{text.slice(at)}</>;
}

/** Where the selection ends, inside of the field. The copy of the text behind the field has the same line breaks. */
function endOfSelection(field: HTMLTextAreaElement): { x: number; y: number } {
  const range = document.createRange();
  const text = field.previousElementSibling!.firstChild!;
  range.setStart(text, field.selectionEnd - 1);
  range.setEnd(text, field.selectionEnd);
  const at = range.getBoundingClientRect();
  const box = field.getBoundingClientRect();
  return { x: at.right - box.left, y: at.bottom - box.top };
}

const SIGNS: Partial<Record<Format, string>> = { bold: 'B', italic: 'I', strike: 'S', code: '<>' };
function FormatBar({ at, onFormat }: { at: { x: number; y: number }; onFormat(format: Format): void }) {
  const names = { ctrl: t('common.key_ctrl'), shift: t('common.key_shift'), delete: '' };
  return (
    <div role="toolbar" aria-label={t('detail.format')} className="format-bar" style={{ top: at.y + 6, left: `max(0px, min(${Math.round(at.x) - 40}px, 100% - var(--bar)))` }}>
      {FORMATS.map((f) => (
        <button key={f.id} type="button" data-format={f.id} aria-label={t(`detail.format_${f.id}`)} data-tip={t(`detail.format_${f.id}`)} data-tip-keys={keyCaps(f.keys, names)[0]!.join(' ')}
          // Keeps the selection in the text field.
          onMouseDown={(e) => e.preventDefault()} onClick={() => onFormat(f.id)}>
          {SIGNS[f.id] ?? <Icon name={f.id === 'link' ? 'link' : 'list'} size={17} />}
        </button>
      ))}
    </div>
  );
}

/**
 * Task name with highlighted tokens and suggestions while a word with a symbol is typed. With `markdown` a text instead:
 * formats for the selection and emojis after ":".
 */
export function TokenInput({ value, onChange, tokens = [], onIgnore, suggest, onEnter, onKey, onLines, label, placeholder, ref, describedBy, enterKeyHint = 'done', markdown, maxLength, className = '' }: {
  value: string; onChange(text: string): void; tokens?: QuickAddToken[];
  onIgnore?(token: QuickAddToken): void; // turn it into plain text
  suggest?(trigger: Trigger): Suggestion[];
  onEnter(e: KeyboardEvent): boolean; // false = the key inserts a line break
  onKey?(e: KeyboardEvent<HTMLTextAreaElement>): void;
  onLines?(before: string, lines: string[], after: string): void; // several lines were pasted
  label: string; placeholder?: string; ref: React.RefObject<HTMLTextAreaElement | null>; describedBy?: string; enterKeyHint?: 'done' | 'enter';
  markdown?: boolean; maxLength?: number; className?: string;
}) {
  const id = useId();
  const [caret, setCaret] = useState<number | null>(null); // null = no focus or a selection
  const [closed, setClosed] = useState<number | null>(null); // start of the word for which the list was closed
  const [active, setActive] = useState(0);
  const [selected, setSelected] = useState<{ x: number; y: number } | null>(null); // end of the selection
  const wanted = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (wanted.current === null) return;
    ref.current?.setSelectionRange(wanted.current, wanted.current);
    setCaret(wanted.current);
    wanted.current = null;
  }, [value, ref]);

  const find = (text: string, at: number) => (markdown && emojiAt(text, at)) || triggerAt(text, at);
  const trigger = caret === null ? null : find(value, caret);
  // A space after a recognised word ends it; without one "#Home" may become "#Home office".
  const complete = trigger && /\s$/.test(trigger.query) && tokens.some((x) => x.start === trigger.start);
  const list = trigger && !complete && trigger.start !== closed
    ? trigger.kind !== 'emoji' ? suggest?.(trigger) ?? []
      : searchEmoji(trigger.query).slice(0, 8).map((e): Suggestion => ({ id: e.emoji, label: emojiName(e), before: <span className="emoji">{e.emoji}</span>, insert: () => e.emoji }))
    : [];
  const index = Math.min(active, list.length - 1);
  useLayer(list.length > 0, false, () => setClosed(trigger!.start));

  const follow = (el: HTMLTextAreaElement) => {
    const next = el.selectionStart === el.selectionEnd ? el.selectionStart : null;
    if (next !== caret) { setCaret(next); setActive(0); }
    if (closed !== null && (next === null || find(el.value, next)?.start !== closed)) setClosed(null);
    if (markdown) setSelected(next === null && el.value === value ? endOfSelection(el) : null);
  };
  // onSelect of React misses the selection handles of a phone and changes by code.
  useEffect(() => {
    if (!markdown) return;
    const update = () => { if (ref.current && document.activeElement === ref.current) follow(ref.current); };
    document.addEventListener('selectionchange', update);
    return () => document.removeEventListener('selectionchange', update);
  });
  const choose = (s: Suggestion) => {
    const text = s.insert();
    if (text === null) return;
    const rest = value.slice(caret!).replace(/^ +/, '');
    wanted.current = trigger!.start + text.length + 1;
    setClosed(trigger!.start);
    onChange(`${value.slice(0, trigger!.start)}${text} ${rest}`);
    ref.current?.focus();
  };
  const format = (kind: Format) => {
    const field = ref.current!;
    editField(field, applyFormat(field.value, field.selectionStart, field.selectionEnd, kind));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    const kind = markdown && formatOf(e.nativeEvent);
    if (kind) { e.preventDefault(); return format(kind); }
    const next = moveOption(e, index, list.length);
    if (next !== undefined) { e.preventDefault(); return setActive(next); }
    if (list.length && !e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); return choose(list[index]!); }
    if (e.key === 'Enter') { if (onEnter(e)) e.preventDefault(); return; }
    if (e.key === 'Backspace' && !list.length && caret !== null) {
      const token = tokens.find((x) => (x.kind === 'description' ? x.start + 2 : x.end) === caret);
      if (token) { e.preventDefault(); return onIgnore?.(token); }
    }
    onKey?.(e);
  };
  return (
    <div className={`token-input ${className}`} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setSelected(null); }}>
      <GrowingTextarea ref={ref} value={value} maxLength={maxLength} aria-label={label} placeholder={placeholder} aria-describedby={describedBy} enterKeyHint={enterKeyHint} autoComplete="off" {...optionProps(id, index, list.length)}
        onChange={(e) => { onChange(e.target.value); follow(e.target); }} onSelect={(e) => follow(e.currentTarget)} onBlur={() => setCaret(null)} onKeyDown={onKeyDown}
        onClick={(e) => {
          const { selectionStart: at, selectionEnd } = e.currentTarget;
          const token = at === selectionEnd && tokens.find((x) => at > x.start && at < (x.kind === 'description' ? x.start + 2 : x.end));
          if (token) onIgnore?.(token);
        }}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text/plain');
          const lines = splitLines(text);
          if (!onLines || e.clipboardData.files.length || lines.length < 2) return;
          e.preventDefault();
          e.stopPropagation();
          onLines(value.slice(0, e.currentTarget.selectionStart), lines, value.slice(e.currentTarget.selectionEnd));
        }}>
        <Highlighted text={value} tokens={tokens} />
      </GrowingTextarea>
      {selected && <FormatBar at={selected} onFormat={format} />}
      {list.length > 0 && <Options id={id} label={label} active={index} options={list.map((s) => ({ ...s, run: () => choose(s) }))} />}
      <span role="status" className="sr-only">
        {list.length ? t('quickadd.suggestions', { n: list.length }) : tokens.length ? t('quickadd.recognized', { list: tokens.map((x) => x.text).join(', ') }) : ''}
      </span>
    </div>
  );
}
