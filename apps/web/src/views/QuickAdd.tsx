import { useEffect, useMemo, useRef, useState } from 'react';
import type { Priority } from '@dumpit/shared';
import { getLang, t } from '../i18n/index.ts';
import { useNow } from '../lib/hooks.ts';
import type { Overlays } from '../lib/overlays.ts';
import { getRoute } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { toast } from '../lib/toast.ts';
import { confirm, Dialog, IconButton, Spinner } from '../ui/index.ts';
import { Extract, Ramble, useAi } from './task/Capture.tsx';
import { canDictate } from './task/Dictation.tsx';
import { inUse, loadDraft } from './task/draft.ts';
import { Editor } from './task/Editor.tsx';
import { makeDue, MAX_CONTENT } from './task/logic.ts';
import type { TaskDefaults } from './task/types.ts';
import '../styles/task.css';

/** A task added from a page should appear on it. */
function viewDefaults(today: string): TaskDefaults {
  const { name, id } = getRoute();
  const { store } = getClient();
  if (name === 'project' && store.get('project', id)) return { project_id: id };
  if (name === 'label') return { labels: [id] };
  if (name === 'today') return { due: makeDue(today, null, null, getLang()) };
  return {};
}

export default function QuickAdd({ prefill, share, project_id, section_id, ramble, onClose }: Overlays['quick_add'] & { onClose(): void }) {
  const ai = useAi();
  const today = useNow().now.slice(0, 10);
  const [defaults] = useState<TaskDefaults>(() => ({
    ...viewDefaults(today), ...(project_id && { project_id, section_id }), ...(prefill?.priority && /^[1-4]$/.test(prefill.priority) && { priority: +prefill.priority as Priority }),
  }));
  const [panel, setPanel] = useState<'form' | 'ramble' | 'extract'>(ramble ? 'ramble' : 'form');
  const initial = useMemo(() => {
    if (!prefill?.content && !prefill?.description && !prefill?.date && !share?.files?.length) return undefined;
    const content = prefill?.content || share?.files?.[0]?.name || '';
    // A shared article does not fit into a name.
    const long = !!share && (content.length > MAX_CONTENT || content.includes('\n'));
    return {
      text: [long ? content.trim().split('\n', 1)[0]!.slice(0, 200) : content, prefill?.date].filter(Boolean).join(' '),
      description: long ? content : prefill?.description, files: share?.files,
    };
  }, [prefill, share]);
  const dictate = canDictate();
  const none = !!ramble && ai.ready && !ai.voice && !dictate;
  useEffect(() => { if (none) toast(t('quickadd.voice_unavailable')); }, [none]);

  const shown = panel === 'ramble' && ai.ready && !ai.voice ? 'form' : panel;
  const pending = useRef(0); // suggested tasks that are not saved yet
  const discard = async () => !pending.current || confirm({ title: t('detail.comment_discard_title'), confirm: t('detail.comment_discard'), danger: true });
  const back = () => { void discard().then((yes) => { if (yes) { pending.current = 0; setPanel('form'); } }); };
  const leave = () => {
    if (shown !== 'form') return void discard().then((yes) => { if (yes) onClose(); });
    if (inUse.has('add') && loadDraft('add')) toast(t('quickadd.draft_kept'));
    onClose();
  };
  const title = t(shown === 'form' ? 'quickadd.title' : shown === 'ramble' ? 'quickadd.ramble' : 'quickadd.extract_title');
  return (
    <Dialog title={title} size="m" className="quick-add" header={shown !== 'form'} onClose={leave}>
      {shown === 'ramble' ? (ai.ready ? <Ramble defaults={defaults} pending={pending} onBack={back} onClose={onClose} /> : <Spinner />)
        : shown === 'extract' ? <Extract defaults={defaults} pending={pending} onBack={back} onClose={onClose} />
          : (
            <Editor variant="dialog" defaults={defaults} initial={initial} onClose={onClose}
              dictation={ai.ready && !ai.voice && dictate ? (ramble ? 'started' : 'button') : undefined}
              tools={<>{ai.voice && <IconButton icon="microphone" label={t('quickadd.ramble')} shortcut="ramble" onClick={() => setPanel('ramble')} />}<IconButton icon="close" label={t('common.close')} className="quick-add-close" onClick={leave} /></>}
              menu={[ai.capture && { label: t('quickadd.extract'), icon: 'sparkles', onSelect: () => setPanel('extract') }]} />
          )}
    </Dialog>
  );
}
