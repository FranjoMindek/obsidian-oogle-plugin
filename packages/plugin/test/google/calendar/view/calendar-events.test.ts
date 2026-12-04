import { describe, expect, it } from "vitest";
import type { GoogleCalendarEvent } from "../../../../src/google/calendar/google-calendar-client.ts";
import {
  allDayEventsOnDay,
  layoutTimedEvents,
  timedEventsOnDay,
  type ViewEvent,
} from "../../../../src/google/calendar/view/calendar-events.ts";

const DAY = new Date(2026, 11, 3);

describe("events on a day", () => {
  it("covers multi day all-day events with an exclusive end", () => {
    const trip = allDay("trip", "2026-12-02", "2026-12-04");
    expect(allDayEventsOnDay([trip], new Date(2026, 11, 3))).toHaveLength(1);
    expect(allDayEventsOnDay([trip], new Date(2026, 11, 4))).toHaveLength(0);
  });

  it("includes timed events that cross midnight on both days", () => {
    const night = timed("night", at(DAY, 22), at(new Date(2026, 11, 4), 2));
    expect(timedEventsOnDay([night], DAY)).toHaveLength(1);
    expect(timedEventsOnDay([night], new Date(2026, 11, 4))).toHaveLength(1);
    expect(timedEventsOnDay([night], new Date(2026, 11, 5))).toHaveLength(0);
  });
});

describe("layoutTimedEvents", () => {
  it("puts overlapping events side by side", () => {
    const placed = layoutTimedEvents(
      [
        timed("a", at(DAY, 9), at(DAY, 11)),
        timed("b", at(DAY, 10), at(DAY, 12)),
        timed("c", at(DAY, 13), at(DAY, 14)),
      ],
      DAY,
    );
    const byId = Object.fromEntries(
      placed.map((item) => [item.viewEvent.event.id, item]),
    );
    expect(byId["a"]).toMatchObject({ column: 0, columnCount: 2 });
    expect(byId["b"]).toMatchObject({ column: 1, columnCount: 2 });
    expect(byId["c"]).toMatchObject({ column: 0, columnCount: 1 });
  });

  it("reuses a column once its event ended", () => {
    const placed = layoutTimedEvents(
      [
        timed("long", at(DAY, 9), at(DAY, 12)),
        timed("first", at(DAY, 9), at(DAY, 10)),
        timed("second", at(DAY, 10), at(DAY, 11)),
      ],
      DAY,
    );
    expect(
      placed.map(({ viewEvent, column, columnCount }) => [
        viewEvent.event.id,
        column,
        columnCount,
      ]),
    ).toEqual([
      ["long", 0, 2],
      ["first", 1, 2],
      ["second", 1, 2],
    ]);
  });

  it("clips to the day and keeps short events readable", () => {
    const [night, short] = layoutTimedEvents(
      [
        timed("night", at(new Date(2026, 11, 2), 22), at(DAY, 2)),
        timed("short", at(DAY, 9), new Date(at(DAY, 9).getTime() + 5 * 60_000)),
      ],
      DAY,
    );
    expect(night).toMatchObject({ startMinute: 0, endMinute: 120 });
    expect(short).toMatchObject({ startMinute: 540, endMinute: 560 });
  });
});

function at(day: Date, hour: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour);
}

function timed(id: string, start: Date, end: Date): ViewEvent {
  return viewEvent({
    id,
    start: { kind: "timed", instant: start },
    end: { kind: "timed", instant: end },
  });
}

function allDay(id: string, startDay: string, endDay: string): ViewEvent {
  return viewEvent({
    id,
    start: { kind: "all-day", day: startDay },
    end: { kind: "all-day", day: endDay },
  });
}

function viewEvent(
  event: Pick<GoogleCalendarEvent, "id" | "start" | "end">,
): ViewEvent {
  return {
    key: event.id,
    event: {
      calendarId: "c1",
      summary: event.id,
      description: "",
      location: "",
      attendees: [],
      organizedBySelf: true,
      reminders: { useDefault: true, overrides: [] },
      recurrence: [],
      ...event,
    },
    accountEmail: "ada@example.com",
    calendar: {
      id: "c1",
      summary: "Ada",
      primary: true,
      canEditEvents: true,
      showsOnlyFreeBusy: false,
      defaultReminders: [],
    },
    color: "#039be5",
  };
}
