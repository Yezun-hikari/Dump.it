import type { FilterError } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';

/** Says what is wrong in a query and marks the place. */
export function QueryError({ query, error, onGoto }: { query: string; error: FilterError; onGoto?(position: number): void }) {
  const { token, position } = error;
  const n = position + 1;
  const end = position + Math.max(1, token.length);
  return (
    <div className="query-error">
      <p className="error" role="status">{token === '(' ? t('search.err_bracket', { n }) : token ? t('search.err_token', { n, token }) : t('search.err_missing', { n })}</p>
      <code aria-hidden="true">{query.slice(0, position)}<mark>{query.slice(position, end) || '\u00a0'}</mark>{query.slice(end)}</code>
      {onGoto && <div><button type="button" className="link" onClick={() => onGoto(position)}>{t('search.err_goto')}</button></div>}
    </div>
  );
}
