import { parseTaskNote } from "./task-note.ts";

/** A synced task note, as views show it. */
export interface TaskItem {
  notePath: string;
  title: string;
  description: string;
  completed: boolean;
  /** `YYYY-MM-DD`. */
  due?: string | undefined;
  accountEmail: string;
  taskListId: string;
  taskListTitle: string;
  googleUrl?: string | undefined;
  /** Not in Google yet; the push is creating it. */
  pendingInGoogle: boolean;
}

/** `undefined` for notes that aren't Google tasks or were deleted there. */
export function parseTaskItem({
  notePath,
  frontmatter,
}: {
  notePath: string;
  frontmatter: Record<string, unknown> | undefined;
}): TaskItem | undefined {
  const note = parseTaskNote(frontmatter);
  // Notes waiting to become Google tasks show too.
  const pendingInGoogle = !note.googleTaskId && note.pushToGoogle;
  if ((!note.googleTaskId && !pendingInGoogle) || note.deleted) {
    return undefined;
  }
  return {
    notePath,
    title: note.title,
    description: note.description,
    completed: note.completed,
    due: note.due,
    accountEmail: note.accountEmail ?? "",
    taskListId: note.googleTaskListId ?? "",
    taskListTitle: note.taskListTitle,
    googleUrl: note.googleUrl,
    pendingInGoogle,
  };
}

/** Tasks due that day, open ones first. */
export function tasksDueOn(
  tasks: readonly TaskItem[],
  dueDayKey: string,
): TaskItem[] {
  return tasks
    .filter((task) => task.due === dueDayKey)
    .sort((a, b) => Number(a.completed) - Number(b.completed) || byTitle(a, b));
}

/** Open tasks due before today: the ones that are late. */
export function isOverdue(task: TaskItem, todayKey: string): boolean {
  return !task.completed && !!task.due && task.due < todayKey;
}

/** Late tasks, oldest first. */
export function overdueTasks(
  tasks: readonly TaskItem[],
  todayKey: string,
): TaskItem[] {
  return openTasks(tasks).filter((task) => isOverdue(task, todayKey));
}

/** Open tasks, soonest due first, undated last. */
export function openTasks(tasks: readonly TaskItem[]): TaskItem[] {
  return tasks
    .filter((task) => !task.completed)
    .sort(
      (a, b) =>
        (a.due ?? "9999").localeCompare(b.due ?? "9999") || byTitle(a, b),
    );
}

/** Dated tasks by `due`, each day ordered like `tasksDueOn`. */
export function tasksByDueDay(
  tasks: readonly TaskItem[],
): Map<string, TaskItem[]> {
  const byDay = new Map<string, TaskItem[]>();
  for (const task of tasks) {
    if (task.due) byDay.set(task.due, [...(byDay.get(task.due) ?? []), task]);
  }
  for (const [day, dayTasks] of byDay)
    byDay.set(day, tasksDueOn(dayTasks, day));
  return byDay;
}

function byTitle(a: TaskItem, b: TaskItem): number {
  return a.title.localeCompare(b.title);
}
