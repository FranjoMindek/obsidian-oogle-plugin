import { describe, expect, it } from "vitest";
import type { GoogleCalendarEvent } from "../../../../src/google/calendar/google-calendar-client.ts";
import {
  changeEnd,
  dateFromInputValue,
  lastDayOfAllDayEvent,
  localDateTimeInputValue,
  moveStart,
  moveTimedTo,
  newEventTimes,
  resizeTimedTo,
  setAllDay,
  shiftByDays,
  snapMinute,
  withPatch,
} from "../../../../src/google/calendar/view/calendar-event-edits.ts";
import { dayKey } from "../../../../src/google/calendar/view/calendar-dates.ts";

describe("event time edits", () => {
  it("keeps the duration when moving a timed start", () => {
    const patch = moveStart(MEETING, new Date(2026, 11, 3, 14));
    expect(patch).toEqual({
      start: { kind: "timed", instant: new Date(2026, 11, 3, 14) },
      end: { kind: "timed", instant: new Date(2026, 11, 3, 15, 30) },
    });
  });

  it("keeps the length when moving an all-day start", () => {
    const patch = moveStart(TRIP, new Date(2026, 11, 10));
    expect(patch).toEqual({
      start: { kind: "all-day", day: "2026-12-10" },
      end: { kind: "all-day", day: "2026-12-13" },
    });
  });

  it("rejects an end before the start", () => {
    expect(changeEnd(MEETING, new Date(2026, 11, 3, 9))).toBeUndefined();
    expect(changeEnd(MEETING, new Date(2026, 11, 3, 12))).toEqual({
      end: { kind: "timed", instant: new Date(2026, 11, 3, 12) },
    });
  });

  it("reads an all-day end as the last day", () => {
    expect(changeEnd(TRIP, new Date(2026, 11, 2))).toEqual({
      end: { kind: "all-day", day: "2026-12-03" },
    });
    expect(changeEnd(TRIP, new Date(2026, 11, 1))).toBeUndefined();
    expect(dayKey(lastDayOfAllDayEvent("2026-12-05") ?? new Date())).toBe(
      "2026-12-04",
    );
  });

  it("switches between all-day and timed", () => {
    expect(setAllDay(MEETING, true)).toEqual({
      start: { kind: "all-day", day: "2026-12-03" },
      end: { kind: "all-day", day: "2026-12-04" },
    });
    expect(setAllDay(TRIP, false)).toEqual({
      start: { kind: "timed", instant: new Date(2026, 11, 2, 9) },
      end: { kind: "timed", instant: new Date(2026, 11, 2, 10) },
    });
    expect(setAllDay(TRIP, true)).toBeUndefined();
  });

  it("round trips input values in local time", () => {
    const date = new Date(2026, 11, 3, 9, 5);
    expect(localDateTimeInputValue(date)).toBe("2026-12-03T09:05");
    expect(dateFromInputValue("2026-12-03T09:05")).toEqual(date);
    expect(dateFromInputValue("2026-12-03")).toEqual(new Date(2026, 11, 3));
    expect(dateFromInputValue("tomorrow")).toBeUndefined();
  });
});

const MEETING: GoogleCalendarEvent = {
  id: "e1",
  calendarId: "c1",
  summary: "Meeting",
  description: "",
  location: "",
  attendees: [],
  organizedBySelf: true,
  reminders: { useDefault: true, overrides: [] },
  recurrence: [],
  start: { kind: "timed", instant: new Date(2026, 11, 3, 10) },
  end: { kind: "timed", instant: new Date(2026, 11, 3, 11, 30) },
};

const TRIP: GoogleCalendarEvent = {
  ...MEETING,
  id: "e2",
  summary: "Trip",
  start: { kind: "all-day", day: "2026-12-02" },
  end: { kind: "all-day", day: "2026-12-05" },
};

describe("drag and create edits", () => {
  it("snaps to 15 minutes within the day", () => {
    expect(snapMinute(67)).toBe(60);
    expect(snapMinute(68)).toBe(75);
    expect(snapMinute(-10)).toBe(0);
    expect(snapMinute(1500)).toBe(1440);
  });

  it("shifts timed and all-day events by days", () => {
    expect(shiftByDays(MEETING, 2)).toEqual({
      start: { kind: "timed", instant: new Date(2026, 11, 5, 10) },
      end: { kind: "timed", instant: new Date(2026, 11, 5, 11, 30) },
    });
    expect(shiftByDays(TRIP, -1)).toEqual({
      start: { kind: "all-day", day: "2026-12-01" },
      end: { kind: "all-day", day: "2026-12-04" },
    });
    expect(shiftByDays(TRIP, 0)).toBeUndefined();
  });

  it("moves a timed event keeping its length", () => {
    expect(
      moveTimedTo(MEETING, {
        day: new Date(2026, 11, 4),
        startMinute: 15 * 60,
      }),
    ).toEqual({
      start: { kind: "timed", instant: new Date(2026, 11, 4, 15) },
      end: { kind: "timed", instant: new Date(2026, 11, 4, 16, 30) },
    });
  });

  it("resizes to at least one step", () => {
    expect(
      resizeTimedTo(MEETING, {
        day: new Date(2026, 11, 3),
        endMinute: 12 * 60,
      }),
    ).toEqual({ end: { kind: "timed", instant: new Date(2026, 11, 3, 12) } });
    expect(
      resizeTimedTo(MEETING, { day: new Date(2026, 11, 3), endMinute: 9 * 60 }),
    ).toEqual({
      end: { kind: "timed", instant: new Date(2026, 11, 3, 10, 15) },
    });
  });

  it("makes new event times", () => {
    const day = new Date(2026, 11, 3);
    expect(newEventTimes({ day, allDay: true })).toEqual({
      start: { kind: "all-day", day: "2026-12-03" },
      end: { kind: "all-day", day: "2026-12-04" },
    });
    expect(newEventTimes({ day, allDay: false, startMinute: 600 })).toEqual({
      start: { kind: "timed", instant: new Date(2026, 11, 3, 10) },
      end: { kind: "timed", instant: new Date(2026, 11, 3, 11) },
    });
    expect(
      newEventTimes({ day, allDay: false, startMinute: 600, endMinute: 600 }),
    ).toEqual({
      start: { kind: "timed", instant: new Date(2026, 11, 3, 10) },
      end: { kind: "timed", instant: new Date(2026, 11, 3, 10, 15) },
    });
  });

  it("applies a patch", () => {
    expect(withPatch(MEETING, { summary: "Retro" }).summary).toBe("Retro");
    expect(withPatch(MEETING, {})).toEqual(MEETING);
  });
});
