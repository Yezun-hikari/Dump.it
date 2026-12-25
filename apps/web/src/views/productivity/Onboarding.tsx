import { useEffect } from 'react';
import type { Completion } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { dispatch, useList, useSettings } from '../../lib/hooks.ts';
import { openOverlay } from '../../lib/overlays.ts';
import { navigate, setQuery, viewPath } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { Icon, IconButton } from '../../ui/index.ts';
import '../../styles/productivity.css';

const STEPS = {
  settings: () => setQuery({ settings: 'general' }), task: () => openOverlay('quick_add'), date: () => openOverlay('quick_add'),
  complete: () => navigate('/today'), project: () => openOverlay('project'), notify: () => setQuery({ settings: 'notifications' }),
};
type Step = keyof typeof STEPS;

function addSample() {
  const project = crypto.randomUUID();
  const section = crypto.randomUUID();
  const parent = crypto.randomUUID();
  const task = (key: 'open' | 'swipe' | 'date' | 'sub' | 'delete', fields: object = {}) =>
    ({ type: 'task_add' as const, args: { id: crypto.randomUUID(), project_id: project, content: t(`productivity.sample_${key}`), ...fields } });
  const done = dispatch([
    { type: 'project_add', args: { id: project, name: t('productivity.sample_project'), color: 'teal' } },
    task('open', { priority: 2 }), task('swipe', { id: parent }), task('sub', { parent_id: parent }),
    { type: 'section_add', args: { id: section, project_id: project, name: t('productivity.sample_section') } },
    task('date', { section_id: section }), task('delete', { section_id: section }),
  ]);
  if (done) navigate(viewPath(`project:${project}`));
}

/** Small list of first steps in the sidebar. Steps are ticked off by doing them. */
export function Onboarding({ completed }: { completed: Completion[] }) {
  const { onboarding } = useSettings();
  const { user_id } = getClient();
  const tasks = useList('task', { created_by_id: user_id });
  const projects = useList('project', { owner_id: user_id });
  const done = new Set(onboarding.done);
  if (tasks.length) done.add('task');
  if (tasks.some((x) => x.due)) done.add('date');
  if (completed.length) done.add('complete');
  if (projects.some((p) => !p.is_inbox)) done.add('project');
  const list = [...done].sort();
  const changed = !onboarding.dismissed && list.join() !== [...onboarding.done].sort().join();
  const save = (patch: object) => dispatch({ type: 'settings_update', args: { onboarding: { ...onboarding, done: list, ...patch } } });
  // Kept in the settings: completed tasks and deleted projects would otherwise undo a step.
  useEffect(() => { if (changed) save({}); }, [changed, list.join()]);
  if (onboarding.dismissed) return null;

  const steps = Object.keys(STEPS) as Step[];
  const count = steps.filter((s) => done.has(s)).length;
  const go = (step: Step) => {
    if (step === 'settings' || step === 'notify') save({ done: [...new Set([...list, step])] });
    STEPS[step]();
  };
  return (
    <section className="onboarding" aria-labelledby="onboarding">
      <header><h2 id="onboarding">{t(count === steps.length ? 'productivity.start_done' : 'productivity.start_title')}</h2><IconButton icon="close" size={16} label={t('productivity.start_dismiss')} onClick={() => save({ dismissed: true })} /></header>
      <progress max={steps.length} value={count} aria-label={t('productivity.start_progress', { done: count, all: steps.length })} />
      <ul>{steps.map((s) => (
        <li key={s} className={done.has(s) ? 'done' : undefined}>
          <button type="button" onClick={() => go(s)}><span className="step-tick">{done.has(s) && <Icon name="check" size={12} />}</span><span>{t(`productivity.start_${s}`)}</span>{done.has(s) && <span className="sr-only">, {t('productivity.start_ticked')}</span>}</button>
        </li>
      ))}</ul>
      {!done.has('project') && <button type="button" className="sample" onClick={addSample}>{t('productivity.start_sample')}</button>}
    </section>
  );
}
