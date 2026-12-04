import { describe, expect, it } from "vitest";
import type { GoogleCalendarEvent } from "../../../../src/google/calendar/google-calendar-client.ts";
import { untilValue } from "../../../../src/google/calendar/view/event-recurrence.ts";
import {
  isFirstOccurrence,
  recurrenceEndingBefore,
  seriesPatch,
  splitSeries,
  withTimesForRecurrence,
} from "../../../../src/google/calendar/view/recurring-event-changes.ts";

const event = (
  fields: Partial<GoogleCalendarEvent> &
    Pick<GoogleCalendarEvent, "start" | "end">,
): GoogleCalendarEvent => ({
  id: "e1",
  calendarId: "c1",
  summary: "Standup",
  description: "",
  location: "",
  attendees: [],
  organizedBySelf: true,
  reminders: { useDefault: true, overrides: [] },
  recurrence: [],
  ...fields,
});

const at = (day: number, hour: number, minute = 0) => ({
  kind: "timed" as const,
  instant: new Date(2026, 11, day, hour, minute),
});

/** Weekly on Tuesdays from December 1, 2026, 9:00 to 9:30. */
const series = event({
  id: "s1",
  start: at(1, 9),
  end: at(1, 9, 30),
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"],
});

/** The December 15 occurrence. */
const occurrence = event({
  id: "s1_20261215",
  start: at(15, 9),
  end: at(15, 9, 30),
  recurringEventId: "s1",
  originalStart: at(15, 9),
});

describe("seriesPatch", () => {
  it("passes other fields through", () => {
    expect(
      seriesPatch({ patch: { summary: "Sync" }, occurrence, series }),
    ).toEqual({ summary: "Sync" });
  });

  it("moves the series like the occurrence moved", () => {
    const patch = seriesPatch({
      patch: { start: at(16, 10), end: at(16, 11) },
      occurrence,
      series,
    });
    expect(patch.start).toEqual(at(2, 10));
    expect(patch.end).toEqual(at(2, 11));
    expect(patch.recurrence).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=WE"]);
  });

  it("sends the series' times with a new rule", () => {
    expect(
      seriesPatch({
        patch: { recurrence: ["RRULE:FREQ=DAILY"] },
        occurrence,
        series,
      }),
    ).toEqual({
      recurrence: ["RRULE:FREQ=DAILY"],
      start: series.start,
      end: series.end,
    });
  });
});

describe("splitSeries", () => {
  it("ends the series the day before and starts a new one with the edit", () => {
    const split = splitSeries({
      patch: { summary: "Sync", start: at(15, 10), end: at(15, 10, 30) },
      occurrence,
      series,
      occurrencesBefore: 0,
    });
    expect(split.endedRecurrence).toEqual([
      `RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=${untilValue("2026-12-14", false)}`,
    ]);
    expect(split.following).toMatchObject({
      summary: "Sync",
      start: at(15, 10),
      end: at(15, 10, 30),
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"],
    });
  });

  it("gives the new series what is left of a count", () => {
    const split = splitSeries({
      patch: {},
      occurrence,
      series: { ...series, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=5"] },
      occurrencesBefore: 2,
    });
    expect(split.endedRecurrence[0]).toMatch(
      /^RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=/,
    );
    expect(split.following.recurrence).toEqual([
      "RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=3",
    ]);
  });
});

describe("recurrenceEndingBefore", () => {
  it("keeps rules it can't read, with a new end", () => {
    expect(
      recurrenceEndingBefore(
        {
          ...series,
          start: { kind: "all-day", day: "2026-12-01" },
          recurrence: ["RRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=-1;COUNT=9"],
        },
        occurrence,
      ),
    ).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=-1;UNTIL=20261214"]);
  });
});

describe("isFirstOccurrence", () => {
  it("compares the original start with the series'", () => {
    expect(isFirstOccurrence(occurrence, series)).toBe(false);
    expect(
      isFirstOccurrence({ ...occurrence, originalStart: at(1, 9) }, series),
    ).toBe(true);
  });
});

describe("withTimesForRecurrence", () => {
  it("adds the event's times to a new rule", () => {
    expect(
      withTimesForRecurrence({ recurrence: ["RRULE:FREQ=DAILY"] }, series),
    ).toEqual({
      recurrence: ["RRULE:FREQ=DAILY"],
      start: series.start,
      end: series.end,
    });
    expect(withTimesForRecurrence({ summary: "x" }, series)).toEqual({
      summary: "x",
    });
  });
});
