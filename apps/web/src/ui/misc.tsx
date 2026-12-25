import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n/index.ts';
import { dismissToast, toasts, type Toast } from '../lib/toast.ts';
import { Button, IconButton } from './Button.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';

export function EmptyState({ icon, title, text, children }: { icon: IconName; title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon name={icon} size={32} /></span>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {children && <div className="empty-actions">{children}</div>}
    </div>
  );
}
export const Spinner = ({ label = t('common.loading') }: { label?: string }) => <span className="spinner" role="status" aria-label={label} />;

function ToastItem({ toast }: { toast: Toast }) {
  useEffect(() => {
    // Hovering or focusing keeps it open, as reaching the button can take a while.
    const timer = setInterval(() => {
      if (!document.querySelector(`[data-toast="${toast.id}"]:is(:hover, :focus-within)`)) dismissToast(toast.id);
    }, toast.kind === 'error' ? 9000 : 7000);
    return () => clearInterval(timer);
  }, [toast]);
  return (
    <div className={`toast toast-${toast.kind}`} data-toast={toast.id}>
      <span>{toast.text}</span>
      {toast.action && <Button variant="ghost" onClick={() => { dismissToast(toast.id); toast.action!.run(); }}>{toast.action.label}</Button>}
      <IconButton icon="close" size={16} label={t('common.dismiss')} onClick={() => dismissToast(toast.id)} />
    </div>
  );
}
export function ToastHost() {
  const list = toasts.use();
  return createPortal(
    <div className="toasts" data-toasts="" role="status" aria-live="polite">{list.map((x) => <ToastItem key={x.id} toast={x} />)}</div>, document.body,
  );
}
