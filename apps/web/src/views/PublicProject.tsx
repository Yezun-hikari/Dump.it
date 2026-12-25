import { useEffect, useMemo, useState } from 'react';
import { COLORS, defaultSettings, type Color } from '@dumpit/shared';
import { getLang, t } from '../i18n/index.ts';
import { api, ApiError, apiUrl } from '../lib/api.ts';
import { errorText } from '../lib/hooks.ts';
import { useTitle } from '../shell/ViewHeader.tsx';
import { Button, EmptyState, Icon, Logo, Markdown, projectIcon, Spinner } from '../ui/index.ts';
import '../styles/collab.css';
import { CommentList, Outline } from './collab/Outline.tsx';
import type { OutlineComment, OutlineSection, OutlineTask } from './collab/outline.ts';
import type { PageProps } from './index.tsx';

interface Data { project: { name: string; color: Color; icon: string | null; description: string }; comments: OutlineComment[]; sections: OutlineSection[]; tasks: OutlineTask[] }

/** Runs without a session: hooks that read the store do not work here. */
export default function PublicProject({ route }: PageProps) {
  const path = `/public/${encodeURIComponent(route.id)}`;
  const [round, setRound] = useState(0);
  const [state, setState] = useState<{ data?: Data; error?: unknown }>({});
  useEffect(() => {
    let active = true;
    setState({});
    api.get<Data>(path).then((data) => { if (active) setState({ data }); }, (error: unknown) => { if (active) setState({ error }); });
    return () => { active = false; };
  }, [path, round]);
  const { data, error } = state;
  useTitle(data?.project.name ?? t('views.public_project'));
  const settings = useMemo(() => defaultSettings('', getLang(), Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  const shared = { settings, fileUrl: (id: string) => apiUrl(`${path}/files/${encodeURIComponent(id)}`) };
  const missing = error instanceof ApiError && error.status === 404;
  return (
    <main id="main" className="public-page">
      <header className="public-bar"><Logo size={24} /><strong>{t('common.app_name')}</strong><span className="hint">{t('collab.public_note')}</span><a href="#/">{t('collab.public_open')}</a></header>
      {!data && !error && <div className="page-loading"><Spinner /></div>}
      {!!error && (
        <EmptyState icon={missing ? 'lock' : 'warning'} title={missing ? t('collab.public_missing') : errorText(error)} text={missing && t('collab.public_missing_text')}>
          {!missing && <Button variant="primary" onClick={() => setRound(round + 1)}>{t('common.retry')}</Button>}
        </EmptyState>
      )}
      {data && (
        <article>
          <h1><Icon name={projectIcon(data.project.icon)} size={26} color={COLORS[data.project.color]} />{data.project.name}</h1>
          {data.project.description && <Markdown text={data.project.description} />}
          <Outline sections={data.sections} tasks={data.tasks} {...shared} />
          {data.comments.length > 0 && <section className="collab-section"><h2>{t('collab.comments', { n: data.comments.length })}</h2><CommentList comments={data.comments} {...shared} /></section>}
        </article>
      )}
    </main>
  );
}
