import { describe, expect, it } from "vitest";
import {
  DEFAULT_CALENDAR_VIEW_STATE,
  defaultSourceColor,
  parseCalendarViewState,
} from "../../../../src/google/calendar/view/calendar-view-state.ts";

describe("parseCalendarViewState", () => {
  it("keeps valid stored values", () => {
    const stored = {
      mode: "month",
      taskTab: "all",
      hiddenSources: ["task-list:l1"],
      colorsBySource: { "task-list:l1": "#33b679" },
      collapsedAccountEmails: ["ada@example.com"],
      newEventCalendarKey: "calendar:ada@example.com/ada@example.com",
      newTaskListKey: "ada@example.com/l1",
    };
    expect(parseCalendarViewState(stored)).toEqual(stored);
  });

  it("drops invalid values", () => {
    expect(
      parseCalendarViewState({
        mode: "year",
        taskTab: 1,
        hiddenSources: [1, "task-list:l1"],
        colorsBySource: { a: "red", b: "#33b679" },
      }),
    ).toEqual({
      ...DEFAULT_CALENDAR_VIEW_STATE,
      hiddenSources: ["task-list:l1"],
      colorsBySource: { b: "#33b679" },
    });
    expect(parseCalendarViewState(null)).toEqual(DEFAULT_CALENDAR_VIEW_STATE);
  });
});

describe("defaultSourceColor", () => {
  it("is stable per source", () => {
    expect(defaultSourceColor("task-list:l1")).toBe(
      defaultSourceColor("task-list:l1"),
    );
    expect(defaultSourceColor("task-list:l1")).toMatch(/^#[0-9a-f]{6}$/);
  });
});
