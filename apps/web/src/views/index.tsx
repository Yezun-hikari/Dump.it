import { lazy, type ComponentType } from 'react';
import type { OverlayName, Overlays } from '../lib/overlays.ts';
import type { Route, RouteName } from '../lib/router.ts';
import { NameDialog, ProjectDialog } from '../shell/ProjectDialog.tsx';
import { ShortcutOverview } from '../shell/ShortcutOverview.tsx';
import { FailedDialog } from '../shell/status.tsx';
import QuickAdd from './QuickAdd.tsx';
import QuickFind from './QuickFind.tsx';

/**
 * The places where features plug into the shell. Every page and dialog has its own file, loaded when it is first needed.
 * Replace the content of a file; the tables here only change for new entries.
 */
export type PageProps = { route: Route };
const project = lazy(() => import('./ProjectView.tsx'));
const day = lazy(() => import('./DayView.tsx'));
const query = lazy(() => import('./QueryView.tsx'));
export const PAGES: Partial<Record<RouteName, ComponentType<PageProps>>> = {
  inbox: project, project, today: day, upcoming: day, assigned: query, label: query, filter: query,
  'filters-labels': lazy(() => import('./FiltersLabels.tsx')),
  projects: lazy(() => import('./Projects.tsx')),
  workspace: lazy(() => import('./Workspace.tsx')),
  templates: lazy(() => import('./Templates.tsx')),
  reporting: lazy(() => import('./Reporting.tsx')),
  productivity: lazy(() => import('./Productivity.tsx')),
  notifications: lazy(() => import('./Notifications.tsx')),
  search: lazy(() => import('./Search.tsx')),
  github: lazy(() => import('./Github.tsx')),
};
/** `/public/<token>`: rendered without a session. */
export const PublicProject = lazy(() => import('./PublicProject.tsx'));

/** Dialogs in the query of the URL, on top of any page. */
export const TaskDetail = lazy(() => import('./TaskDetail.tsx')); // ?task=<id>
export const Settings = lazy(() => import('./Settings.tsx')); // ?settings=<page>
export const GithubDetail = lazy(() => import('./github/Detail.tsx')); // ?issue=<owner>/<name>/<number>

export const OVERLAYS: { [K in OverlayName]: ComponentType<Overlays[K] & { onClose(): void }> } = {
  shortcuts: ShortcutOverview,
  print: lazy(() => import('./tasks/PrintDialog.tsx')),
  sync_failed: FailedDialog,
  project: ProjectDialog,
  name: NameDialog,
  status: lazy(() => import('./settings/Status.tsx')),
  // Not lazy: people type right after the shortcut, and React shows a lazy dialog only after 300 ms.
  quick_add: QuickAdd,
  share_comment: lazy(() => import('./ShareComment.tsx')),
  search: QuickFind,
  project_share: lazy(() => import('./ProjectShare.tsx')),
  project_move: lazy(() => import('./ProjectMove.tsx')),
  project_address: lazy(() => import('./ProjectAddress.tsx')),
  project_import: lazy(() => import('./ProjectImport.tsx')),
  project_export: lazy(() => import('./ProjectExport.tsx')),
  template_save: lazy(() => import('./TemplateSave.tsx')),
  label: lazy(() => import('./search/LabelDialog.tsx')),
  filter: lazy(() => import('./search/FilterDialog.tsx')),
  github_new: lazy(() => import('./github/NewIssue.tsx')),
};
