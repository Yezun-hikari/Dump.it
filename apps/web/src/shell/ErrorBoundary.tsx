import { Component, type ErrorInfo, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { Button, EmptyState } from '../ui/index.ts';

/** Give it a `key` (the route), so that another page starts without the error. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error(error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <EmptyState icon="warning" title={t('shell.error_title')} text={t('shell.error_text')}>
        <Button onClick={() => this.setState({ error: null })}>{t('common.retry')}</Button>
        <Button variant="primary" onClick={() => location.reload()}>{t('shell.error_reload')}</Button>
      </EmptyState>
    );
  }
}
