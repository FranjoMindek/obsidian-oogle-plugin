import { describe, expect, it } from "vitest";
import {
  DEFAULT_GOOGLE_TASKS_SETTINGS,
  parseGoogleTasksSettings,
} from "../../../src/google/tasks/google-tasks-settings.ts";

describe("parseGoogleTasksSettings", () => {
  it("keeps valid stored values", () => {
    const stored = {
      tasksSyncEnabled: true,
      tasksNotesFolder: "Tasks",
      tasksSyncIntervalMinutes: 15,
      tasksDefaultAccountEmail: "ada@example.com",
      tasksDefaultTaskListTitle: "Errands",
      tasksWhenDeletedInGoogle: "trash-note",
      tasksWhenNoteDeleted: "delete-task",
    } as const;
    expect(parseGoogleTasksSettings(stored)).toEqual(stored);
  });

  it("falls back to defaults for invalid values", () => {
    expect(
      parseGoogleTasksSettings({
        tasksSyncEnabled: "yes",
        tasksNotesFolder: 1,
        tasksSyncIntervalMinutes: 0,
        tasksDefaultAccountEmail: null,
        tasksWhenDeletedInGoogle: "burn-it",
        tasksWhenNoteDeleted: true,
      }),
    ).toEqual(DEFAULT_GOOGLE_TASKS_SETTINGS);
  });
});
