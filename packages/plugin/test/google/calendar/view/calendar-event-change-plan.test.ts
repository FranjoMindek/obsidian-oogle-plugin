import { describe, expect, it } from "vitest";
import type { GoogleCalendarEvent } from "../../../../src/google/calendar/google-calendar-client.ts";
import {
  needsOccurrenceCount,
  planChanges,
} from "../../../../src/google/calendar/view/calendar-event-change-plan.ts";
import { untilValue } from "../../../../src/google/calendar/view/event-recurrence.ts";

const at = (day: number, hour: number, minute = 0) => ({
  kind: "timed" as const,
  instant: new Date(2026, 11, day, hour, minute),
});

const event = (
  fields: Partial<GoogleCalendarEvent> & Pick<GoogleCalendarEvent, "id">,
): GoogleCalendarEvent => ({
  calendarId: "c1",
  summary: "Standup",
  description: "",
  location: "",
  start: at(1, 9),
  end: at(1, 9, 30),
  attendees: [],
  organizedBySelf: true,
  reminders: { useDefault: true, overrides: [] },
  recurrence: [],
  ...fields,
});

/** Weekly on Tuesdays from December 1, 2026, 9:00 to 9:30. */
const series = event({
  id: "s1",
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=5"],
});

const occurrence = event({
  id: "s1_20261215",
  start: at(15, 9),
  end: at(15, 9, 30),
  recurringEventId: "s1",
  originalStart: at(15, 9),
});

const firstOccurrence = {
  ...occurrence,
  id: "s1_20261201",
  start: at(1, 9),
  end: at(1, 9, 30),
  originalStart: at(1, 9),
};

const edit = { kind: "edit" as const, patch: { summary: "Sync" } };
const remove = { kind: "remove" as const, notifyGuests: false };
const ended = [
  `RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=${untilValue("2026-12-14", false)}`,
];

describe("planChanges", () => {
  it("patches or deletes a single event", () => {
    const single = event({ id: "e1" });
    expect(
      planChanges({
        request: edit,
        recurringScope: "all",
        event: single,
        series: undefined,
      }),
    ).toEqual([{ kind: "patch", eventId: "e1", patch: { summary: "Sync" } }]);
    expect(
      planChanges({
        request: remove,
        recurringScope: "all",
        event: single,
        series: undefined,
      }),
    ).toEqual([{ kind: "delete", eventId: "e1", notifyGuests: false }]);
  });

  it("sends an occurrence's times with a new rule for just it", () => {
    expect(
      planChanges({
        request: { kind: "edit", patch: { recurrence: ["RRULE:FREQ=DAILY"] } },
        recurringScope: "this",
        event: occurrence,
        series,
      }),
    ).toEqual([
      {
        kind: "patch",
        eventId: occurrence.id,
        patch: {
          recurrence: ["RRULE:FREQ=DAILY"],
          start: occurrence.start,
          end: occurrence.end,
        },
      },
    ]);
  });

  it("changes the series for all, or the following from the first", () => {
    for (const [recurringScope, from] of [
      ["all", occurrence],
      ["following", firstOccurrence],
    ] as const) {
      expect(
        planChanges({ request: edit, recurringScope, event: from, series }),
      ).toEqual([{ kind: "patch", eventId: "s1", patch: { summary: "Sync" } }]);
      expect(
        planChanges({ request: remove, recurringScope, event: from, series }),
      ).toEqual([{ kind: "delete", eventId: "s1", notifyGuests: false }]);
    }
  });

  it("splits the series for the following, undoing the end on failure", () => {
    const [ending, insert] = planChanges({
      request: edit,
      recurringScope: "following",
      event: occurrence,
      series,
      occurrencesBefore: 2,
    });
    expect(ending).toEqual({
      kind: "patch",
      eventId: "s1",
      patch: { recurrence: ended, start: series.start, end: series.end },
      undo: {
        recurrence: series.recurrence,
        start: series.start,
        end: series.end,
      },
    });
    expect(insert).toMatchObject({
      kind: "insert",
      fields: {
        summary: "Sync",
        start: occurrence.start,
        recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=3"],
      },
    });
  });

  it("only ends the series when deleting the following", () => {
    expect(
      planChanges({
        request: remove,
        recurringScope: "following",
        event: occurrence,
        series,
      }),
    ).toEqual([
      expect.objectContaining({
        kind: "patch",
        eventId: "s1",
        patch: { recurrence: ended, start: series.start, end: series.end },
      }),
    ]);
  });

  it("needs the series beyond just one occurrence", () => {
    expect(() =>
      planChanges({
        request: edit,
        recurringScope: "all",
        event: occurrence,
        series: undefined,
      }),
    ).toThrow();
  });
});

describe("needsOccurrenceCount", () => {
  it("counts only for a split of a series ending after a count", () => {
    const base = {
      request: edit,
      recurringScope: "following" as const,
      series,
    };
    expect(needsOccurrenceCount({ ...base, event: occurrence })).toBe(true);
    expect(needsOccurrenceCount({ ...base, event: firstOccurrence })).toBe(
      false,
    );
    expect(
      needsOccurrenceCount({
        ...base,
        event: occurrence,
        recurringScope: "all",
      }),
    ).toBe(false);
    expect(
      needsOccurrenceCount({
        ...base,
        event: occurrence,
        series: { ...series, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"] },
      }),
    ).toBe(false);
  });
});
