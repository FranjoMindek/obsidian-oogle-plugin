import type { SettingDefinitionGroup } from "obsidian";
import type { GoogleAccountManager } from "../../accounts/google-account-manager.ts";
import { featuresFullyGrantedByScopes } from "../../google-features.ts";
import {
  MIN_TASKS_SYNC_INTERVAL_MINUTES,
  type WhenTaskDeletedInGoogle,
  type WhenTaskNoteDeleted,
} from "../google-tasks-settings.ts";
import type { GoogleTasksSync } from "../google-tasks-sync.ts";

/**
 * The **Google Tasks** group: turning sync on, where notes go, how often,
 * defaults for new tasks, and what deleting does.
 */
export function googleTasksSettings({
  googleTasksSync,
  googleAccountManager,
}: {
  googleTasksSync: GoogleTasksSync;
  googleAccountManager: GoogleAccountManager;
}): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Google Tasks",
    items: [
      {
        name: "Sync Google Tasks",
        desc: "Creates a note for each task and keeps it up to date. Pick the folder before turning this on.",
        control: { type: "toggle", key: "tasksSyncEnabled" },
      },
      {
        name: "Task notes folder",
        desc: "Oogle creates a note for each task here, for every account and list. Filter them with Bases using the note properties.",
        control: { type: "folder", key: "tasksNotesFolder" },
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
        name: "Default account",
        desc: "For new tasks whose note has no google-account.",
        control: {
          type: "dropdown",
          key: "tasksDefaultAccountEmail",
          options: defaultAccountOptions({
            googleAccountManager,
            selectedEmail: googleTasksSync.settings.tasksDefaultAccountEmail,
          }),
        },
      },
      {
        name: "Default list",
        desc: "For new tasks whose note has no google-task-list. Leave empty for your default Google list.",
        control: {
          type: "text",
          key: "tasksDefaultTaskListTitle",
          placeholder: "My Tasks",
        },
      },
      {
        name: "When a task is deleted in Google",
        control: {
          type: "dropdown",
          key: "tasksWhenDeletedInGoogle",
          options: WHEN_DELETED_IN_GOOGLE_OPTION_NAMES,
        },
      },
      {
        name: "When a task note is deleted",
        control: {
          type: "dropdown",
          key: "tasksWhenNoteDeleted",
          options: WHEN_NOTE_DELETED_OPTION_NAMES,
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

/** Accounts with Tasks access, plus a saved choice that has since gone. */
function defaultAccountOptions({
  googleAccountManager,
  selectedEmail,
}: {
  googleAccountManager: GoogleAccountManager;
  selectedEmail: string;
}): Record<string, string> {
  const emails = googleAccountManager.connectedAccounts
    .filter((account) =>
      featuresFullyGrantedByScopes(account.grantedScopes).includes("tasks"),
    )
    .map(({ email }) => email);
  if (selectedEmail && !emails.includes(selectedEmail)) {
    emails.push(selectedEmail);
  }
  return {
    "": "The only account with Tasks",
    ...Object.fromEntries(emails.map((email) => [email, email])),
  };
}

const WHEN_DELETED_IN_GOOGLE_OPTION_NAMES: Record<
  WhenTaskDeletedInGoogle,
  string
> = {
  "keep-note": "Keep the note, marked deleted",
  "trash-note": "Move the note to trash",
};

const WHEN_NOTE_DELETED_OPTION_NAMES: Record<WhenTaskNoteDeleted, string> = {
  "keep-task": "Keep the Google task",
  "delete-task": "Delete the Google task",
};
