import type { GoogleTask, GoogleTaskList } from "./google-tasks-client.ts";
import type { TaskNoteSubfolders } from "./google-tasks-settings.ts";

/** Frontmatter keys of a task note. Users can build Bases views on them. */
export const TASK_NOTE_PROPERTY = {
  title: "title",
  completed: "completed",
  due: "due",
  completedAt: "completed-at",
  googleAccount: "google-account",
  googleTaskList: "google-task-list",
  parent: "parent",
  googleLinks: "google-links",
  googleUrl: "google-url",
  googleTaskId: "google-task-id",
  googleTaskListId: "google-task-list-id",
  googleUpdated: "google-updated",
  /** `false` stops syncing the note both ways. */
  pushToGoogle: "oogle-push-to-google",
} as const;

/**
 * Every Oogle property of a task note. `undefined` means the property should
 * be absent, e.g. `completed-at` of an open task.
 */
export type TaskNoteFrontmatter = Record<
  (typeof TASK_NOTE_PROPERTY)[keyof typeof TASK_NOTE_PROPERTY],
  string | boolean | string[] | undefined
>;

export function taskNoteFrontmatter({
  task,
  taskList,
  accountEmail,
  parentWikilink,
}: {
  task: GoogleTask;
  taskList: GoogleTaskList;
  accountEmail: string;
  /** `[[...]]` link to the parent task's note. */
  parentWikilink?: string | undefined;
}): TaskNoteFrontmatter {
  const links = task.links.map(({ link }) => link);
  return {
    [TASK_NOTE_PROPERTY.title]: task.title,
    [TASK_NOTE_PROPERTY.completed]: task.status === "completed",
    [TASK_NOTE_PROPERTY.due]: task.due ? dateProperty(task.due) : undefined,
    [TASK_NOTE_PROPERTY.completedAt]: task.completedAt
      ? localDateTimeProperty(task.completedAt)
      : undefined,
    [TASK_NOTE_PROPERTY.googleAccount]: accountEmail,
    [TASK_NOTE_PROPERTY.googleTaskList]: taskList.title,
    [TASK_NOTE_PROPERTY.parent]: parentWikilink,
    [TASK_NOTE_PROPERTY.googleLinks]: links.length > 0 ? links : undefined,
    [TASK_NOTE_PROPERTY.googleUrl]: task.webViewLink,
    [TASK_NOTE_PROPERTY.googleTaskId]: task.id,
    [TASK_NOTE_PROPERTY.googleTaskListId]: taskList.id,
    [TASK_NOTE_PROPERTY.googleUpdated]: task.updated,
    [TASK_NOTE_PROPERTY.pushToGoogle]: true,
  };
}

/** Notes stay synced unless the user set `oogle-push-to-google: false`. */
export function isSyncedWithGoogle(
  frontmatter: Record<string, unknown> | undefined,
): boolean {
  return frontmatter?.[TASK_NOTE_PROPERTY.pushToGoogle] !== false;
}

/** The task's notes are the note body. */
export function taskNoteBody(task: GoogleTask): string {
  return task.notes ?? "";
}

/** Content of a new task note. */
export function newTaskNoteContent({
  frontmatterYaml,
  body,
}: {
  /** Output of Obsidian's `stringifyYaml`. */
  frontmatterYaml: string;
  body: string;
}): string {
  return `---\n${frontmatterYaml}---\n${body}`;
}

/** Leaves out absent properties, for writing a new note. */
export function presentProperties(
  frontmatter: TaskNoteFrontmatter,
): Record<string, string | boolean | string[]> {
  return Object.fromEntries(
    Object.entries(frontmatter).filter(([, value]) => value !== undefined),
  ) as Record<string, string | boolean | string[]>;
}

/** Replaces everything after the frontmatter, keeping the frontmatter as is. */
export function replaceNoteBody(content: string, body: string): string {
  const frontmatter = FRONTMATTER_BLOCK.exec(content)?.[0] ?? "";
  return `${frontmatter}${body}`;
}

/** A file name from the task title, without characters Obsidian rejects. */
export function taskNoteBasename(title: string): string {
  const basename = safePathSegment(title).slice(0, MAX_BASENAME_LENGTH).trim();
  return basename === "" ? "Untitled task" : basename;
}

export function taskNoteFolder({
  notesFolder,
  subfolders,
  accountEmail,
  taskListTitle,
}: {
  notesFolder: string;
  subfolders: TaskNoteSubfolders;
  accountEmail: string;
  taskListTitle: string;
}): string {
  const listFolder = safePathSegment(taskListTitle) || "Untitled list";
  const segments = {
    none: [notesFolder],
    list: [notesFolder, listFolder],
    "account-and-list": [
      notesFolder,
      safePathSegment(accountEmail),
      listFolder,
    ],
  }[subfolders];
  return segments.filter((segment) => segment.trim() !== "").join("/");
}

/** Parents come before their subtasks, so subtask notes can link to them. */
export function parentsFirst(tasks: readonly GoogleTask[]): GoogleTask[] {
  return [
    ...tasks.filter((task) => !task.parent),
    ...tasks.filter((task) => task.parent),
  ];
}

/** `2026-12-01T00:00:00.000Z` becomes `2026-12-01`. Google keeps only the date. */
function dateProperty(rfc3339: string): string {
  return rfc3339.slice(0, 10);
}

/** Obsidian's datetime property format, in local time. */
function localDateTimeProperty(rfc3339: string): string {
  const date = new Date(rfc3339);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

function safePathSegment(text: string): string {
  return text
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");
}

const FRONTMATTER_BLOCK = /^---\r?\n(?:[\s\S]*?\r?\n)?---(?:\r?\n|$)/;
const MAX_BASENAME_LENGTH = 100;
