import type {
  GoogleCalendarEvent,
  GoogleCalendarEventPatch,
} from "../google-calendar-client.ts";
import { addDays, dateFromDayKey, dayKey } from "./calendar-dates.ts";

/**
 * Time edits from the details panel, as patches. Moving the start keeps the
 * duration, like Google Calendar. `undefined` means the edit isn't valid.
 */

export function moveStart(
  event: GoogleCalendarEvent,
  /** `YYYY-MM-DD` for all-day events, a local datetime for timed ones. */
  newStart: Date,
): GoogleCalendarEventPatch | undefined {
  const { start, end } = event;
  if (start.kind === "timed" && end.kind === "timed") {
    const duration = end.instant.getTime() - start.instant.getTime();
    return {
      start: { kind: "timed", instant: newStart },
      end: { kind: "timed", instant: new Date(newStart.getTime() + duration) },
    };
  }
  if (start.kind === "all-day" && end.kind === "all-day") {
    const days = daysBetween(start.day, end.day);
    if (days === undefined) return undefined;
    return {
      start: { kind: "all-day", day: dayKey(newStart) },
      end: { kind: "all-day", day: dayKey(addDays(newStart, days)) },
    };
  }
  return undefined;
}

/** For all-day events `newEnd` is the last day, as people read it. */
export function changeEnd(
  event: GoogleCalendarEvent,
  newEnd: Date,
): GoogleCalendarEventPatch | undefined {
  const { start } = event;
  if (start.kind === "timed") {
    return newEnd.getTime() > start.instant.getTime()
      ? { end: { kind: "timed", instant: newEnd } }
      : undefined;
  }
  const exclusiveEnd = dayKey(addDays(newEnd, 1));
  return exclusiveEnd > start.day
    ? { end: { kind: "all-day", day: exclusiveEnd } }
    : undefined;
}

/**
 * Switches between all-day and timed. A timed event becomes the days it
 * covers; an all-day event becomes 9:00 to 10:00 on its first day.
 */
export function setAllDay(
  event: GoogleCalendarEvent,
  allDay: boolean,
): GoogleCalendarEventPatch | undefined {
  const { start, end } = event;
  if (allDay && start.kind === "timed" && end.kind === "timed") {
    const firstDay = dayKey(start.instant);
    // An end at midnight doesn't cover that day.
    const lastInstant = new Date(end.instant.getTime() - 1);
    const lastDay =
      dayKey(lastInstant) < firstDay ? firstDay : dayKey(lastInstant);
    const exclusiveEnd = dateFromDayKey(lastDay);
    return {
      start: { kind: "all-day", day: firstDay },
      end: {
        kind: "all-day",
        day: exclusiveEnd ? dayKey(addDays(exclusiveEnd, 1)) : firstDay,
      },
    };
  }
  if (!allDay && start.kind === "all-day") {
    const firstDay = dateFromDayKey(start.day);
    if (!firstDay) return undefined;
    const startInstant = new Date(firstDay.getTime());
    startInstant.setHours(9);
    const endInstant = new Date(firstDay.getTime());
    endInstant.setHours(10);
    return {
      start: { kind: "timed", instant: startInstant },
      end: { kind: "timed", instant: endInstant },
    };
  }
  return undefined;
}

/** The last day of an all-day event, since Google's end is exclusive. */
export function lastDayOfAllDayEvent(endDay: string): Date | undefined {
  const end = dateFromDayKey(endDay);
  return end ? addDays(end, -1) : undefined;
}

/** `2026-12-03T09:15`, the value of a `datetime-local` input. */
export function localDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Reads a `datetime-local` or `date` input as a local time. */
export function dateFromInputValue(value: string): Date | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dateFromDayKey(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return undefined;
  const [, year, month, day, hour, minute] = match.map(Number);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined
  ) {
    return undefined;
  }
  return new Date(year, month - 1, day, hour, minute);
}

function daysBetween(fromDay: string, toDay: string): number | undefined {
  const from = dateFromDayKey(fromDay);
  const to = dateFromDayKey(toDay);
  if (!from || !to) return undefined;
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

/** Drag edits snap to this many minutes. */
export const DRAG_SNAP_MINUTES = 15;

/** Rounds to the snap step, within the day. */
export function snapMinute(minute: number, step = DRAG_SNAP_MINUTES): number {
  return Math.min(24 * 60, Math.max(0, Math.round(minute / step) * step));
}

/** Moves an event by whole days, keeping its times. */
export function shiftByDays(
  event: GoogleCalendarEvent,
  days: number,
): GoogleCalendarEventPatch | undefined {
  if (days === 0) return undefined;
  const { start, end } = event;
  if (start.kind === "timed" && end.kind === "timed") {
    return {
      start: {
        kind: "timed",
        instant: addDaysKeepingTime(start.instant, days),
      },
      end: { kind: "timed", instant: addDaysKeepingTime(end.instant, days) },
    };
  }
  if (start.kind === "all-day" && end.kind === "all-day") {
    const startDay = dateFromDayKey(start.day);
    const endDay = dateFromDayKey(end.day);
    if (!startDay || !endDay) return undefined;
    return {
      start: { kind: "all-day", day: dayKey(addDays(startDay, days)) },
      end: { kind: "all-day", day: dayKey(addDays(endDay, days)) },
    };
  }
  return undefined;
}

/** A timed event dragged to start at `startMinute` of `day`, same length. */
export function moveTimedTo(
  event: GoogleCalendarEvent,
  { day, startMinute }: { day: Date; startMinute: number },
): GoogleCalendarEventPatch | undefined {
  return moveStart(event, atMinute(day, startMinute));
}

/** A timed event's end dragged to `endMinute` of `day`, at least one step long. */
export function resizeTimedTo(
  event: GoogleCalendarEvent,
  { day, endMinute }: { day: Date; endMinute: number },
): GoogleCalendarEventPatch | undefined {
  if (event.start.kind !== "timed") return undefined;
  const minimumEnd = event.start.instant.getTime() + DRAG_SNAP_MINUTES * 60_000;
  const end = atMinute(day, endMinute);
  return {
    end: {
      kind: "timed",
      instant: new Date(Math.max(minimumEnd, end.getTime())),
    },
  };
}

/**
 * Times of a new event: an all-day event on the day, or a timed one between
 * the minutes, an hour long when no end is given.
 */
export function newEventTimes(
  options:
    | { day: Date; allDay: true }
    | { day: Date; allDay: false; startMinute: number; endMinute?: number },
): Pick<GoogleCalendarEvent, "start" | "end"> {
  if (options.allDay) {
    return {
      start: { kind: "all-day", day: dayKey(options.day) },
      end: { kind: "all-day", day: dayKey(addDays(options.day, 1)) },
    };
  }
  const startMinute = Math.min(
    options.startMinute,
    24 * 60 - DRAG_SNAP_MINUTES,
  );
  const endMinute = Math.max(
    startMinute + DRAG_SNAP_MINUTES,
    options.endMinute ?? startMinute + 60,
  );
  return {
    start: { kind: "timed", instant: atMinute(options.day, startMinute) },
    end: { kind: "timed", instant: atMinute(options.day, endMinute) },
  };
}

/** The event with a patch applied, for drafts and instant feedback. */
export function withPatch(
  event: GoogleCalendarEvent,
  patch: GoogleCalendarEventPatch,
): GoogleCalendarEvent {
  return {
    ...event,
    ...(patch.summary === undefined ? {} : { summary: patch.summary }),
    ...(patch.description === undefined
      ? {}
      : { description: patch.description }),
    ...(patch.location === undefined ? {} : { location: patch.location }),
    ...(patch.start ? { start: patch.start } : {}),
    ...(patch.end ? { end: patch.end } : {}),
    ...(patch.recurrence ? { recurrence: patch.recurrence } : {}),
  };
}

function atMinute(day: Date, minute: number): Date {
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    Math.floor(minute / 60),
    minute % 60,
  );
}

/** Same local time on another day, across daylight saving changes. */
function addDaysKeepingTime(instant: Date, days: number): Date {
  return new Date(
    instant.getFullYear(),
    instant.getMonth(),
    instant.getDate() + days,
    instant.getHours(),
    instant.getMinutes(),
  );
}
