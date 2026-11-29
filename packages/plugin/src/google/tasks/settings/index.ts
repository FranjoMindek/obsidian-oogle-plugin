import type { SettingDefinitionGroup } from "obsidian";
import {
  MIN_TASKS_SYNC_INTERVAL_MINUTES,
  type TaskNoteSubfolders,
} from "../google-tasks-settings.ts";
import type { GoogleTasksSync } from "../google-tasks-sync.ts";

/** The **Google Tasks** group: where task notes go and how often to sync. */
export function googleTasksSettings({
  googleTasksSync,
}: {
  googleTasksSync: GoogleTasksSync;
}): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Google Tasks",
    items: [
      {
        name: "Task notes folder",
        desc: "Where Oogle creates a note for each task pulled from Google.",
        control: { type: "folder", key: "tasksNotesFolder" },
      },
      {
        name: "Subfolders",
        desc: "Applies to new task notes. Existing notes stay where they are.",
        control: {
          type: "dropdown",
          key: "tasksNoteSubfolders",
          options: SUBFOLDER_OPTION_NAMES,
        },
      },
      {
        name: "Sync every",
        desc: "Minutes between syncs.",
        control: {
          type: "number",
          key: "tasksSyncIntervalMinutes",
          min: MIN_TASKS_SYNC_INTERVAL_MINUTES,
          step: 1,
          validate: (minutes) =>
            minutes >= MIN_TASKS_SYNC_INTERVAL_MINUTES
              ? undefined
              : `At least ${MIN_TASKS_SYNC_INTERVAL_MINUTES} minute.`,
        },
      },
      {
        name: "Sync now",
        desc: "Pulls tasks changed in Google since the last sync.",
        action: () =>
          void googleTasksSync.syncAllAccounts({ trigger: "manual" }),
      },
    ],
  };
}

const SUBFOLDER_OPTION_NAMES: Record<TaskNoteSubfolders, string> = {
  none: "None",
  list: "One per task list",
  "account-and-list": "One per account, then task list",
};
