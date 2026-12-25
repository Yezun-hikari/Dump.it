import { useContext, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n/index.ts';
import { useLayer } from '../lib/layers.ts';
import { LayerDepth } from '../lib/shortcuts.ts';
import { createValue } from '../lib/store.ts';
import { Button, IconButton } from './Button.tsx';

const open: HTMLElement[] = [];
/** Everything except the topmost dialog and the toasts is out of reach, which also keeps the Tab key inside. */
function updateInert() {
  const top = open.at(-1);
  for (const el of document.body.children) {
    if (el instanceof HTMLElement && !el.hasAttribute('data-toasts')) el.inert = !!top && el !== top;
  }
}

/**
 * Modal dialog. Mount it to open it. The first `autoFocus` or `data-autofocus` element gets the focus, otherwise the dialog.
 * With `onSubmit` the content is a form. `size="full"` fills a phone screen.
 */
export function Dialog({ title, onClose, children, footer, onSubmit, size = 'm', header = true, className = '' }: {
  title: string; onClose(): void; children: ReactNode; footer?: ReactNode; onSubmit?(): void;
  size?: 's' | 'm' | 'l' | 'full'; header?: boolean; className?: string;
}) {
  const id = useId();
  const backdrop = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLElement>(null);
  const depth = useContext(LayerDepth);
  const [before] = useState(() => document.activeElement);
  const pressedOutside = useRef(false);
  useLayer(true, true, onClose);

  useLayoutEffect(() => {
    const el = backdrop.current!;
    open.push(el);
    updateInert();
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[data-autofocus]') ?? box.current!).focus();
    return () => {
      open.splice(open.indexOf(el), 1);
      updateInert();
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [before]);

  const content = (
    <>
      {header && (
        <header className="dialog-header">
          <h2 id={id}>{title}</h2>
          <IconButton icon="close" label={t('common.close')} onClick={onClose} />
        </header>
      )}
      <div className="dialog-body">{children}</div>
      {footer && <footer className="dialog-footer">{footer}</footer>}
    </>
  );
  const props = {
    role: 'dialog', 'aria-modal': true, tabIndex: -1, className: `dialog dialog-${size} ${className}`,
    ...(header ? { 'aria-labelledby': id } : { 'aria-label': title }),
  };
  return createPortal(
    <LayerDepth value={depth + 1}>
      <div ref={backdrop} className="backdrop"
        // Selecting text and releasing the button outside must not close the dialog.
        onPointerDown={(e) => { e.stopPropagation(); pressedOutside.current = e.target === e.currentTarget; }}
        onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget && pressedOutside.current) onClose(); }}>
        {onSubmit
          ? <form ref={(el) => { box.current = el; }} {...props} onSubmit={(e: FormEvent) => { e.preventDefault(); e.stopPropagation(); onSubmit(); }}>{content}</form>
          : <section ref={box} {...props}>{content}</section>}
      </div>
    </LayerDepth>,
    document.body,
  );
}

interface Question { title: string; text?: ReactNode; confirm?: string; danger?: boolean; answer(yes: boolean): void }
const question = createValue<Question | null>(null);

/** `if (await confirm({ title, text, confirm: t('common.delete'), danger: true })) …` */
export function confirm(options: Omit<Question, 'answer'>): Promise<boolean> {
  question.get()?.answer(false);
  return new Promise((resolve) => question.set({ ...options, answer: (yes) => { question.set(null); resolve(yes); } }));
}
export function ConfirmHost() {
  const q = question.use();
  if (!q) return null;
  return (
    <Dialog title={q.title} size="s" onClose={() => q.answer(false)} onSubmit={() => q.answer(true)} footer={
      <>
        <Button onClick={() => q.answer(false)}>{t('common.cancel')}</Button>
        <Button type="submit" variant={q.danger ? 'danger' : 'primary'} data-autofocus>{q.confirm ?? t('common.ok')}</Button>
      </>
    }>{q.text}</Dialog>
  );
}
