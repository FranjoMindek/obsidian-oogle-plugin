export const TASK_NOTE_SUBFOLDERS = [
  "none",
  "list",
  "account-and-list",
] as const;

export type TaskNoteSubfolders = (typeof TASK_NOTE_SUBFOLDERS)[number];

export interface GoogleTasksSettings {
  /** Vault folder for notes of tasks pulled from Google. */
  tasksNotesFolder: string;
  tasksNoteSubfolders: TaskNoteSubfolders;
  tasksSyncIntervalMinutes: number;
}

export const DEFAULT_GOOGLE_TASKS_SETTINGS: GoogleTasksSettings = {
  tasksNotesFolder: "Google Tasks",
  tasksNoteSubfolders: "list",
  tasksSyncIntervalMinutes: 5,
};

export const MIN_TASKS_SYNC_INTERVAL_MINUTES = 1;

export function parseGoogleTasksSettings(
  stored: Partial<Record<keyof GoogleTasksSettings, unknown>>,
): GoogleTasksSettings {
  const defaults = DEFAULT_GOOGLE_TASKS_SETTINGS;
  const { tasksNotesFolder, tasksNoteSubfolders, tasksSyncIntervalMinutes } =
    stored;
  return {
    tasksNotesFolder:
      typeof tasksNotesFolder === "string"
        ? tasksNotesFolder
        : defaults.tasksNotesFolder,
    tasksNoteSubfolders:
      TASK_NOTE_SUBFOLDERS.find(
        (subfolders) => subfolders === tasksNoteSubfolders,
      ) ?? defaults.tasksNoteSubfolders,
    tasksSyncIntervalMinutes:
      typeof tasksSyncIntervalMinutes === "number" &&
      tasksSyncIntervalMinutes >= MIN_TASKS_SYNC_INTERVAL_MINUTES
        ? tasksSyncIntervalMinutes
        : defaults.tasksSyncIntervalMinutes,
  };
}
