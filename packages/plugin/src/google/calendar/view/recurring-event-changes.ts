import type {
  GoogleCalendarEvent,
  GoogleCalendarEventPatch,
  GoogleCalendarEventTime,
  NewGoogleCalendarEvent,
} from "../google-calendar-client.ts";
import { addDays, dayKey } from "./calendar-dates.ts";
import {
  dateOfTime,
  eventRepeatOf,
  recurrenceWithRule,
  shiftRuleDays,
  untilValue,
} from "./event-recurrence.ts";

/**
 * What an edit of one occurrence of a repeating event changes, like Google
 * Calendar asks: just it, it and the ones after it, or the whole series.
 */
export type RecurringScope = "this" | "following" | "all";

/** An occurrence of a series, as listed with `singleEvents`. */
export function isOccurrence(event: GoogleCalendarEvent): boolean {
  return event.recurringEventId !== undefined;
}

/** Google needs the times next to a new rule, for their time zone. */
export function withTimesForRecurrence(
  patch: GoogleCalendarEventPatch,
  event: GoogleCalendarEvent,
): GoogleCalendarEventPatch {
  if (!patch.recurrence || patch.start) return patch;
  return { ...patch, start: event.start, end: patch.end ?? event.end };
}

export function isFirstOccurrence(
  occurrence: GoogleCalendarEvent,
  series: GoogleCalendarEvent,
): boolean {
  return isSameTime(occurrence.originalStart ?? occurrence.start, series.start);
}

/**
 * The patch for a whole series from an edit of one occurrence. A time edit
 * moves the series by as many days as the occurrence moved, and gives it the
 * occurrence's new time of day and length.
 */
export function seriesPatch({
  patch,
  occurrence,
  series,
}: {
  patch: GoogleCalendarEventPatch;
  occurrence: GoogleCalendarEvent;
  series: GoogleCalendarEvent;
}): GoogleCalendarEventPatch {
  const {
    start: _start,
    end: _end,
    recurrence: _recurrence,
    ...fields
  } = patch;
  const moved = movedTimes({ patch, occurrence, seriesStart: series.start });
  const times = moved ?? { start: series.start, end: series.end };
  const recurrence =
    patch.recurrence ??
    (moved &&
      shiftedRecurrence({
        recurrence: series.recurrence,
        dayShift: moved.dayShift,
        start: moved.start,
      }));
  return {
    ...fields,
    ...(moved || recurrence ? { start: times.start, end: times.end } : {}),
    ...(recurrence ? { recurrence } : {}),
  };
}

/** A series split at an occurrence, for edits of it and the ones after. */
export interface SeriesSplit {
  /** The series' recurrence, now ending the day before the occurrence. */
  endedRecurrence: string[];
  /** A new series from the occurrence on, with the edit. */
  following: NewGoogleCalendarEvent;
}

export function splitSeries({
  patch,
  occurrence,
  series,
  occurrencesBefore,
}: {
  patch: GoogleCalendarEventPatch;
  occurrence: GoogleCalendarEvent;
  series: GoogleCalendarEvent;
  /** For a series ending after a count, the occurrences the old part keeps. */
  occurrencesBefore: number;
}): SeriesSplit {
  const start = patch.start ?? occurrence.start;
  const end = patch.end ?? occurrence.end;
  const dayShift = daysBetween(occurrence.start, start);
  return {
    endedRecurrence: recurrenceEndingBefore(series, occurrence),
    following: {
      summary: patch.summary ?? occurrence.summary,
      description: patch.description ?? occurrence.description,
      location: patch.location ?? occurrence.location,
      start,
      end,
      attendees: patch.attendees ?? occurrence.attendees,
      reminders: patch.reminders ?? occurrence.reminders,
      recurrence:
        patch.recurrence ??
        shiftedRecurrence({
          recurrence: withCountReducedBy(series.recurrence, occurrencesBefore),
          dayShift,
          start,
        }),
    },
  };
}

/** The series' recurrence, ending the day before the occurrence. */
export function recurrenceEndingBefore(
  series: GoogleCalendarEvent,
  occurrence: GoogleCalendarEvent,
): string[] {
  const lastDay = dayKey(
    addDays(dateOfTime(occurrence.originalStart ?? occurrence.start), -1),
  );
  const until = untilValue(lastDay, series.start.kind === "all-day");
  return series.recurrence.map((line) =>
    line.startsWith("RRULE:")
      ? [
          ...ruleParts(line).filter((part) => !/^(COUNT|UNTIL)=/i.test(part)),
          `UNTIL=${until}`,
        ].join(";")
      : line,
  );
}

/** The occurrence's start for the ending series' count to stop before. */
export function occurrenceSplitInstant(occurrence: GoogleCalendarEvent): Date {
  const original = occurrence.originalStart ?? occurrence.start;
  return original.kind === "timed" ? original.instant : dateOfTime(original);
}

/** Whether the series ends after a number of occurrences. */
export function endsAfterCount(series: GoogleCalendarEvent): boolean {
  return series.recurrence.some(
    (line) => line.startsWith("RRULE:") && /(^|[:;])COUNT=/i.test(line),
  );
}

function movedTimes({
  patch,
  occurrence,
  seriesStart,
}: {
  patch: GoogleCalendarEventPatch;
  occurrence: GoogleCalendarEvent;
  seriesStart: GoogleCalendarEventTime;
}):
  | {
      start: GoogleCalendarEventTime;
      end: GoogleCalendarEventTime;
      dayShift: number;
    }
  | undefined {
  if (!patch.start && !patch.end) return undefined;
  const newStart = patch.start ?? occurrence.start;
  const newEnd = patch.end ?? occurrence.end;
  const dayShift = daysBetween(occurrence.start, newStart);
  const seriesDay = addDays(dateOfTime(seriesStart), dayShift);
  if (newStart.kind === "timed" && newEnd.kind === "timed") {
    const start = new Date(
      seriesDay.getFullYear(),
      seriesDay.getMonth(),
      seriesDay.getDate(),
      newStart.instant.getHours(),
      newStart.instant.getMinutes(),
    );
    const length = newEnd.instant.getTime() - newStart.instant.getTime();
    return {
      start: { kind: "timed", instant: start },
      end: { kind: "timed", instant: new Date(start.getTime() + length) },
      dayShift,
    };
  }
  const length = daysBetween(newStart, newEnd);
  return {
    start: { kind: "all-day", day: dayKey(seriesDay) },
    end: { kind: "all-day", day: dayKey(addDays(seriesDay, length)) },
    dayShift,
  };
}

/**
 * The recurrence for a series that moved by `dayShift` days to `start`.
 * Rules Oogle can't read stay as they are.
 */
function shiftedRecurrence({
  recurrence,
  dayShift,
  start,
}: {
  recurrence: string[];
  dayShift: number;
  start: GoogleCalendarEventTime;
}): string[] {
  const repeat = eventRepeatOf(recurrence);
  if (repeat.kind !== "rule") return recurrence;
  return recurrenceWithRule({
    recurrence,
    rule: shiftRuleDays(repeat.rule, dayShift),
    start,
  });
}

function withCountReducedBy(
  recurrence: readonly string[],
  occurrencesBefore: number,
): string[] {
  return recurrence.map((line) => {
    if (!line.startsWith("RRULE:")) return line;
    return ruleParts(line)
      .map((part) => {
        const count = /^COUNT=(\d+)$/i.exec(part)?.[1];
        return count === undefined
          ? part
          : `COUNT=${Math.max(1, Number(count) - occurrencesBefore)}`;
      })
      .join(";");
  });
}

/** `RRULE:FREQ=DAILY;COUNT=3` as `["RRULE:FREQ=DAILY", "COUNT=3"]`. */
function ruleParts(line: string): string[] {
  return line.split(";").filter((part) => part !== "");
}

function isSameTime(
  a: GoogleCalendarEventTime,
  b: GoogleCalendarEventTime,
): boolean {
  if (a.kind === "timed" && b.kind === "timed") {
    return a.instant.getTime() === b.instant.getTime();
  }
  return a.kind === "all-day" && b.kind === "all-day" && a.day === b.day;
}

function daysBetween(
  from: GoogleCalendarEventTime,
  to: GoogleCalendarEventTime,
): number {
  return Math.round(
    (dateOfTime(to).getTime() - dateOfTime(from).getTime()) / 86_400_000,
  );
}
