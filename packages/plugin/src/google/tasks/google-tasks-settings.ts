import * as v from "valibot";
import { parseWithFallbacks } from "../../shared/valibot.ts";

export const WHEN_TASK_DELETED_IN_GOOGLE = ["keep-note", "trash-note"] as const;
export type WhenTaskDeletedInGoogle =
  (typeof WHEN_TASK_DELETED_IN_GOOGLE)[number];

export const WHEN_TASK_NOTE_DELETED = ["keep-task", "delete-task"] as const;
export type WhenTaskNoteDeleted = (typeof WHEN_TASK_NOTE_DELETED)[number];

export interface GoogleTasksSettings {
  /** Off until the user turns it on, so nothing lands in the vault unasked. */
  tasksSyncEnabled: boolean;
  /** Vault folder for notes of tasks pulled from Google. */
  tasksNotesFolder: string;
  tasksSyncIntervalMinutes: number;
  /** Account for new tasks without `google-account`. Empty: the only one. */
  tasksDefaultAccountEmail: string;
  /** List title for new tasks without `google-task-list`. Empty: Google's default. */
  tasksDefaultTaskListTitle: string;
  tasksWhenDeletedInGoogle: WhenTaskDeletedInGoogle;
  tasksWhenNoteDeleted: WhenTaskNoteDeleted;
}

export const DEFAULT_GOOGLE_TASKS_SETTINGS: GoogleTasksSettings = {
  tasksSyncEnabled: false,
  tasksNotesFolder: "Google Tasks",
  tasksSyncIntervalMinutes: 5,
  tasksDefaultAccountEmail: "",
  tasksDefaultTaskListTitle: "",
  tasksWhenDeletedInGoogle: "keep-note",
  tasksWhenNoteDeleted: "keep-task",
};

export const MIN_TASKS_SYNC_INTERVAL_MINUTES = 1;

/** Stored Tasks settings; each invalid value falls back to its default. */
export const GOOGLE_TASKS_SETTINGS_ENTRIES = {
  tasksSyncEnabled: v.fallback(
    v.boolean(),
    DEFAULT_GOOGLE_TASKS_SETTINGS.tasksSyncEnabled,
  ),
  tasksNotesFolder: v.fallback(
    v.string(),
    DEFAULT_GOOGLE_TASKS_SETTINGS.tasksNotesFolder,
  ),
  tasksSyncIntervalMinutes: v.fallback(
    v.pipe(v.number(), v.minValue(MIN_TASKS_SYNC_INTERVAL_MINUTES)),
    DEFAULT_GOOGLE_TASKS_SETTINGS.tasksSyncIntervalMinutes,
  ),
  tasksDefaultAccountEmail: v.fallback(
    v.string(),
    DEFAULT_GOOGLE_TASKS_SETTINGS.tasksDefaultAccountEmail,
  ),
  tasksDefaultTaskListTitle: v.fallback(
    v.string(),
    DEFAULT_GOOGLE_TASKS_SETTINGS.tasksDefaultTaskListTitle,
  ),
  tasksWhenDeletedInGoogle: v.fallback(
    v.picklist(WHEN_TASK_DELETED_IN_GOOGLE),
    DEFAULT_GOOGLE_TASKS_SETTINGS.tasksWhenDeletedInGoogle,
  ),
  tasksWhenNoteDeleted: v.fallback(
    v.picklist(WHEN_TASK_NOTE_DELETED),
    DEFAULT_GOOGLE_TASKS_SETTINGS.tasksWhenNoteDeleted,
  ),
};

export function parseGoogleTasksSettings(stored: unknown): GoogleTasksSettings {
  return parseWithFallbacks(v.object(GOOGLE_TASKS_SETTINGS_ENTRIES), stored);
}
