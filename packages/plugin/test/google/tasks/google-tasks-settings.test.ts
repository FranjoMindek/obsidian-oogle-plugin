import { describe, expect, it } from "vitest";
import {
  DEFAULT_GOOGLE_TASKS_SETTINGS,
  parseGoogleTasksSettings,
} from "../../../src/google/tasks/google-tasks-settings.ts";

describe("parseGoogleTasksSettings", () => {
  it("keeps valid stored values", () => {
    const stored = {
      tasksNotesFolder: "Tasks",
      tasksNoteSubfolders: "none",
      tasksSyncIntervalMinutes: 15,
    } as const;
    expect(parseGoogleTasksSettings(stored)).toEqual(stored);
  });

  it("falls back to defaults for invalid values", () => {
    expect(
      parseGoogleTasksSettings({
        tasksNotesFolder: 1,
        tasksNoteSubfolders: "per-color",
        tasksSyncIntervalMinutes: 0,
      }),
    ).toEqual(DEFAULT_GOOGLE_TASKS_SETTINGS);
  });
});
