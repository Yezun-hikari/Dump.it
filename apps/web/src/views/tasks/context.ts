import type { ID, Task, ViewOptions } from '@dumpit/shared';

export interface TaskContext {
  view: string; // view key as in ViewOptions
  project_id?: ID; // the project of a project view
  readonly?: boolean;
}
export interface TaskViewProps { tasks: Task[]; options: ViewOptions; context: TaskContext }
