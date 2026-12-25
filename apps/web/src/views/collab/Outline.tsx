import { useMemo } from 'react';
import { formatDue, nowContext, type UserSettings } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { InlineMarkdown, Markdown, Icon } from '../../ui/index.ts';
import '../../styles/collab.css';
import { outline, type OutlineComment, type OutlineNode, type OutlineSection, type OutlineTask } from './outline.ts';

interface Shared { settings: UserSettings; fileUrl?(id: string): string }

export function CommentList({ comments, settings, fileUrl }: Shared & { comments: OutlineComment[] }) {
  return (
    <ul className="ol-comments">
      {comments.map((c) => (
        <li key={c.id}>
          {c.created_at && (
            <p className="hint"><strong>{c.author ?? t('collab.unknown_author')}</strong> · {new Date(c.created_at).toLocaleString(settings.lang, { dateStyle: 'medium', timeStyle: 'short', hour12: settings.time_format === 12 })}</p>
          )}
          {c.content && <Markdown text={c.content} />}
          {c.file && (fileUrl
            ? <p><a href={fileUrl(c.file.id)} target="_blank" rel="noopener noreferrer" className="ol-file"><Icon name="attach" size={16} />{c.file.name || t('collab.attachment')}</a></p>
            : <p className="ol-file"><Icon name="attach" size={16} />{c.file.name}</p>)}
        </li>
      ))}
    </ul>
  );
}

function Task({ task, ctx, ...shared }: Shared & { task: OutlineNode; ctx: ReturnType<typeof nowContext> }) {
  const { settings } = shared;
  const heading = task.content.startsWith('* ');
  const late = task.due && task.due.date.slice(0, 10) < ctx.now.slice(0, 10);
  return (
    <li>
      <div className="ol-task">
        {!heading && <span className={`ol-tick p${task.priority}`} role="img" aria-label={t('collab.priority', { n: task.priority })} />}
        <div>
          <p className={heading ? 'ol-heading' : undefined}><InlineMarkdown text={heading ? task.content.slice(2) : task.content} /></p>
          {task.description && <div className="ol-description"><Markdown text={task.description} /></div>}
          {(task.due || task.deadline || task.labels.length > 0 || task.assignee) && (
            <p className="ol-meta">
              {task.due && <span className={late ? 'late' : undefined}><Icon name={task.due.is_recurring ? 'recurring' : 'calendar'} size={14} />{formatDue(task.due, settings.lang, ctx, settings.time_format)}</span>}
              {task.deadline && <span><Icon name="deadline" size={14} />{t('collab.deadline', { date: formatDue({ date: task.deadline.date, timezone: null, string: '', lang: settings.lang, is_recurring: false }, settings.lang, ctx, settings.time_format) })}</span>}
              {task.labels.map((l) => <span key={l}><Icon name="label" size={14} />{l}</span>)}
              {task.assignee && <span aria-label={t('collab.assigned_to', { name: task.assignee })}><Icon name="person" size={14} />{task.assignee}</span>}
            </p>
          )}
          {!!task.comments?.length && (
            <details className="ol-details"><summary>{t('collab.comments', { n: task.comments.length })}</summary><CommentList comments={task.comments} {...shared} /></details>
          )}
        </div>
      </div>
      {task.children.length > 0 && <ul>{task.children.map((c) => <Task key={c.id} task={c} ctx={ctx} {...shared} />)}</ul>}
    </li>
  );
}

/** Sections, tasks and sub-tasks to read. Works without a session. */
export function Outline({ sections, tasks, ...shared }: Shared & { sections: OutlineSection[]; tasks: OutlineTask[] }) {
  const { settings } = shared;
  const ctx = useMemo(() => nowContext(new Date().toISOString(), settings), [settings]);
  const groups = useMemo(() => outline(sections, tasks), [sections, tasks]);
  if (!groups.length) return <p className="hint">{t('collab.empty_project')}</p>;
  return (
    <div className="outline">
      {groups.map(({ section, tasks: list }) => (
        <section key={section?.id ?? ''} aria-label={section?.name}>
          {section && <h3>{section.name}</h3>}
          {section?.description && <div className="ol-description"><Markdown text={section.description} /></div>}
          <ul>{list.map((x) => <Task key={x.id} task={x} ctx={ctx} {...shared} />)}</ul>
        </section>
      ))}
    </div>
  );
}
