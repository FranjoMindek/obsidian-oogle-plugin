import * as v from "valibot";
import {
  optionalText,
  parseWithFallbacks,
  textOrEmpty,
} from "../../shared/valibot.ts";
import type {
  GoogleTask,
  GoogleTaskList,
  GoogleTaskPatch,
} from "./google-tasks-client.ts";

/** Dates and datetimes start with `YYYY-MM-DD`. */
const DATE_PREFIX = /^\d{4}-\d{2}-\d{2}/;

/**
 * Frontmatter keys of a task note. Users can build Bases views on them. The
 * file name is the Google task id, so `title` holds the title. The body is
 * the user's own and never synced.
 */
export const TASK_NOTE_PROPERTY = {
  title: "title",
  description: "description",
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
  /** Hash of the synced values as last synced, see `syncedValuesHash`. */
  googleSyncedHash: "google-synced-hash",
  /** Only `true` syncs the note, both ways. */
  pushToGoogle: "oogle-push-to-google",
  /** Set when the task was deleted in Google and the note kept. */
  deleted: "deleted",
} as const;

/**
 * Every Oogle property of a task note. `null` keeps an empty field the user
 * can fill in; `undefined` means the property should be absent, e.g.
 * `completed-at` of an open task.
 */
export type TaskNoteFrontmatter = Record<
  (typeof TASK_NOTE_PROPERTY)[keyof typeof TASK_NOTE_PROPERTY],
  string | boolean | string[] | null | undefined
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
    // Always present, so it can be edited without adding the property first.
    [TASK_NOTE_PROPERTY.description]: task.notes ?? "",
    [TASK_NOTE_PROPERTY.completed]: task.status === "completed",
    // `null` shows an empty date field, so a due date can be added in place.
    [TASK_NOTE_PROPERTY.due]: task.due ? dateProperty(task.due) : null,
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
    [TASK_NOTE_PROPERTY.googleSyncedHash]: syncedValuesHash(
      syncedValuesFromGoogleTask({
        task,
        taskListTitle: taskList.title,
        parentWikilink,
      }),
    ),
    [TASK_NOTE_PROPERTY.pushToGoogle]: true,
    [TASK_NOTE_PROPERTY.deleted]: undefined,
  };
}

/** Only notes with `oogle-push-to-google: true` sync. */
export function isSyncedWithGoogle(
  frontmatter: Record<string, unknown> | undefined,
): boolean {
  return parseTaskNote(frontmatter).pushToGoogle;
}

/**
 * What syncs both ways between a note and its Google task. The list and
 * parent move the task; the rest is patched.
 */
export interface TaskNoteSyncedValues {
  title: string;
  /** Google calls it `notes`. */
  description: string;
  completed: boolean;
  /** `YYYY-MM-DD`. */
  due?: string | undefined;
  taskListTitle: string;
  /** The `parent` property as written, e.g. `[[abc123]]`. Empty for none. */
  parent: string;
}

/** The synced values a pulled task gets in its note. */
export function syncedValuesFromGoogleTask({
  task,
  taskListTitle,
  parentWikilink,
}: {
  task: GoogleTask;
  taskListTitle: string;
  parentWikilink?: string | undefined;
}): TaskNoteSyncedValues {
  return {
    title: task.title,
    description: task.notes ?? "",
    completed: task.status === "completed",
    due: task.due ? dateProperty(task.due) : undefined,
    taskListTitle,
    parent: parentWikilink ?? "",
  };
}

export function parseSyncedValuesFromNote(
  frontmatter: Record<string, unknown> | undefined,
): TaskNoteSyncedValues {
  const note = parseTaskNote(frontmatter);
  return {
    title: note.title,
    description: note.description,
    completed: note.completed,
    due: note.due,
    taskListTitle: note.taskListTitle,
    parent: note.parent,
  };
}

/** A task note's properties, read and typed; anything invalid is empty. */
export interface TaskNoteFields {
  title: string;
  description: string;
  completed: boolean;
  /** `YYYY-MM-DD`; a datetime is read as its date. */
  due: string | undefined;
  accountEmail: string | undefined;
  taskListTitle: string;
  /** The `parent` property as written, e.g. `[[abc123]]`. */
  parent: string;
  googleTaskId: string | undefined;
  googleTaskListId: string | undefined;
  googleUpdated: string | undefined;
  googleSyncedHash: string | undefined;
  googleUrl: string | undefined;
  /** Only `true` counts. */
  pushToGoogle: boolean;
  deleted: boolean;
}

export function parseTaskNote(frontmatter: unknown): TaskNoteFields {
  return parseWithFallbacks(TASK_NOTE_SCHEMA, frontmatter);
}

/** `true` for exactly `true`; missing or anything else is `false`. */
const onlyTrue = v.fallback(v.boolean(), false);

const TASK_NOTE_SCHEMA = v.pipe(
  v.object({
    [TASK_NOTE_PROPERTY.title]: textOrEmpty,
    [TASK_NOTE_PROPERTY.description]: textOrEmpty,
    [TASK_NOTE_PROPERTY.completed]: onlyTrue,
    [TASK_NOTE_PROPERTY.due]: v.fallback(
      v.optional(
        v.pipe(
          v.string(),
          v.regex(DATE_PREFIX),
          v.transform((due) => due.slice(0, 10)),
        ),
      ),
      undefined,
    ),
    [TASK_NOTE_PROPERTY.googleAccount]: optionalText,
    [TASK_NOTE_PROPERTY.googleTaskList]: textOrEmpty,
    [TASK_NOTE_PROPERTY.parent]: textOrEmpty,
    [TASK_NOTE_PROPERTY.googleTaskId]: optionalText,
    [TASK_NOTE_PROPERTY.googleTaskListId]: optionalText,
    [TASK_NOTE_PROPERTY.googleUpdated]: optionalText,
    [TASK_NOTE_PROPERTY.googleSyncedHash]: optionalText,
    [TASK_NOTE_PROPERTY.googleUrl]: optionalText,
    [TASK_NOTE_PROPERTY.pushToGoogle]: onlyTrue,
    [TASK_NOTE_PROPERTY.deleted]: onlyTrue,
  }),
  v.transform((note): TaskNoteFields => ({
    title: note[TASK_NOTE_PROPERTY.title],
    description: note[TASK_NOTE_PROPERTY.description],
    completed: note[TASK_NOTE_PROPERTY.completed],
    due: note[TASK_NOTE_PROPERTY.due],
    accountEmail: note[TASK_NOTE_PROPERTY.googleAccount],
    taskListTitle: note[TASK_NOTE_PROPERTY.googleTaskList],
    parent: note[TASK_NOTE_PROPERTY.parent],
    googleTaskId: note[TASK_NOTE_PROPERTY.googleTaskId],
    googleTaskListId: note[TASK_NOTE_PROPERTY.googleTaskListId],
    googleUpdated: note[TASK_NOTE_PROPERTY.googleUpdated],
    googleSyncedHash: note[TASK_NOTE_PROPERTY.googleSyncedHash],
    googleUrl: note[TASK_NOTE_PROPERTY.googleUrl],
    pushToGoogle: note[TASK_NOTE_PROPERTY.pushToGoogle],
    deleted: note[TASK_NOTE_PROPERTY.deleted],
  })),
);

/** `[[abc123|Weekly shop]]` becomes `abc123`. Anything else isn't a link. */
export function wikilinkPath(property: string): string | undefined {
  const inner = /^\s*\[\[([^\]]+)\]\]\s*$/.exec(property)?.[1];
  const path = inner?.split("|")[0]?.split("#")[0]?.trim();
  return path ? path : undefined;
}

/** Short FNV-1a hash, to notice that synced values changed. */
export function syncedValuesHash(values: TaskNoteSyncedValues): string {
  const text = JSON.stringify([
    values.title,
    values.description,
    values.completed,
    values.due ?? null,
    values.taskListTitle,
    values.parent,
  ]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Which side a sync keeps when a note and its Google task may both have
 * changed since the last sync. When both did, the newer change wins, and
 * Google only when strictly newer.
 */
export interface ConflictResolution {
  /** `none` when neither side changed. */
  winner: "google" | "obsidian" | "none";
  /** Both sides changed, so the losing change is dropped. */
  conflict: boolean;
}

export function resolveConflict({
  frontmatter,
  noteModifiedAt,
  googleUpdated,
}: {
  frontmatter: Record<string, unknown> | undefined;
  /** Epoch ms of the note's last edit. */
  noteModifiedAt: number;
  /** The task's `updated` in Google, RFC 3339. */
  googleUpdated: string;
}): ConflictResolution {
  const noteChanged = hasUnpushedEdits(frontmatter);
  const googleChanged =
    googleUpdated !== parseTaskNote(frontmatter).googleUpdated;
  if (noteChanged && googleChanged) {
    return {
      winner:
        Date.parse(googleUpdated) > noteModifiedAt ? "google" : "obsidian",
      conflict: true,
    };
  }
  if (noteChanged) return { winner: "obsidian", conflict: false };
  if (googleChanged) return { winner: "google", conflict: false };
  return { winner: "none", conflict: false };
}

/** Synced values changed since the last pull or push. */
export function hasUnpushedEdits(
  frontmatter: Record<string, unknown> | undefined,
): boolean {
  return (
    syncedValuesHash(parseSyncedValuesFromNote(frontmatter)) !==
    parseTaskNote(frontmatter).googleSyncedHash
  );
}

/** The task title for notices, since the file name is an id. */
export function taskNoteTitle({
  path,
  frontmatter,
}: {
  path: string;
  frontmatter: Record<string, unknown> | undefined;
}): string {
  return parseTaskNote(frontmatter).title || notePathBasename(path);
}

/** `Tasks/abc.md` becomes `abc`. */
export function notePathBasename(path: string): string {
  return (path.split("/").at(-1) ?? path).replace(/\.md$/, "");
}

/** `Tasks/abc.md` becomes `Tasks`; a note at the vault root gives `""`. */
export function notePathFolder(path: string): string {
  return path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
}

/** The patchable fields as Oogle writes them. Moves are separate. */
export function googleTaskPatch(values: TaskNoteSyncedValues): GoogleTaskPatch {
  return {
    title: values.title,
    notes: values.description,
    status: values.completed ? "completed" : "needsAction",
    due: values.due ? `${values.due}T00:00:00.000Z` : null,
    ...(values.completed ? {} : { completed: null }),
  };
}

/**
 * Properties of a task note made in Obsidian, before Google has the task:
 * no ids yet, and `oogle-push-to-google` so the push creates it.
 */
export function newTaskNoteProperties({
  title,
  description,
  due,
  accountEmail,
  taskListTitle,
}: {
  title: string;
  description: string;
  due: string | null;
  accountEmail: string;
  taskListTitle: string;
}): Record<string, string | boolean | null> {
  return {
    [TASK_NOTE_PROPERTY.title]: title,
    [TASK_NOTE_PROPERTY.description]: description,
    [TASK_NOTE_PROPERTY.completed]: false,
    [TASK_NOTE_PROPERTY.due]: due,
    [TASK_NOTE_PROPERTY.googleAccount]: accountEmail,
    [TASK_NOTE_PROPERTY.googleTaskList]: taskListTitle,
    [TASK_NOTE_PROPERTY.pushToGoogle]: true,
  };
}

/**
 * A readable file name until the push renames the note to its task id:
 * the title without characters file names can't have.
 */
export function newTaskNoteBasename(title: string): string {
  const basename = title
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 100)
    .trim();
  return basename || "New task";
}

/** Leaves out absent properties, for writing a new note. */
export function presentProperties(
  frontmatter: TaskNoteFrontmatter,
): Record<string, string | boolean | string[] | null> {
  return Object.fromEntries(
    Object.entries(frontmatter).filter(([, value]) => value !== undefined),
  ) as Record<string, string | boolean | string[] | null>;
}

/**
 * The note's file name: the Google task id. Ids are opaque, so anything but
 * letters, digits, `-` and `_` is replaced to keep it a valid file name.
 */
export function taskNoteBasename(taskId: string): string {
  return taskId.replace(/[^A-Za-z0-9_-]/g, "_");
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
