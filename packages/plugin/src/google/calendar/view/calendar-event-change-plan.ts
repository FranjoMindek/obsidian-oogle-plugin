import type {
  GoogleCalendarEvent,
  GoogleCalendarEventPatch,
  NewGoogleCalendarEvent,
} from "../google-calendar-client.ts";
import {
  endsAfterCount,
  isFirstOccurrence,
  followingSeries,
  isOccurrence,
  type RecurringScope,
  recurrenceEndingBefore,
  seriesPatch,
  withTimesForRecurrence,
} from "./recurring-event-changes.ts";

/** What the user asked for: an edit or a deletion. */
export type EventChangeRequest =
  | { kind: "edit"; patch: GoogleCalendarEventPatch }
  | { kind: "remove"; notifyGuests: boolean };

/** One call to Google, in one calendar. */
export type GoogleEventCall =
  | {
      kind: "patch";
      eventId: string;
      patch: GoogleCalendarEventPatch;
      /** Puts the event back if a later call fails. */
      undo?: GoogleCalendarEventPatch;
    }
  | { kind: "insert"; fields: NewGoogleCalendarEvent }
  | { kind: "delete"; eventId: string; notifyGuests: boolean };

/**
 * The Google calls for a change of an event, like Google Calendar makes
 * them. For an occurrence of a repeating event, `recurringScope` picks what changes:
 * - `this`: only the occurrence;
 * - `all`, or `following` from the first occurrence: the series;
 * - `following`: the series ends the day before, and for an edit a new
 *   series with the edit starts at the occurrence.
 */
export function planChanges({
  request,
  recurringScope,
  event,
  series,
  occurrencesBefore = 0,
}: {
  request: EventChangeRequest;
  recurringScope: RecurringScope;
  event: GoogleCalendarEvent;
  /** Needed unless the recurring scope is `this` or the event isn't an occurrence. */
  series: GoogleCalendarEvent | undefined;
  /** See `needsOccurrenceCount`. */
  occurrencesBefore?: number;
}): GoogleEventCall[] {
  if (recurringScope === "this" || !isOccurrence(event)) {
    return request.kind === "edit"
      ? [
          {
            kind: "patch",
            eventId: event.id,
            patch: withTimesForRecurrence(request.patch, event),
          },
        ]
      : [
          {
            kind: "delete",
            eventId: event.id,
            notifyGuests: request.notifyGuests,
          },
        ];
  }
  if (!series) throw new Error("The event's series is gone");
  if (recurringScope === "all" || isFirstOccurrence(event, series)) {
    return request.kind === "edit"
      ? [
          {
            kind: "patch",
            eventId: series.id,
            patch: seriesPatch({
              patch: request.patch,
              occurrence: event,
              series,
            }),
          },
        ]
      : [
          {
            kind: "delete",
            eventId: series.id,
            notifyGuests: request.notifyGuests,
          },
        ];
  }
  const ending: GoogleEventCall = {
    kind: "patch",
    eventId: series.id,
    patch: {
      recurrence: recurrenceEndingBefore(series, event),
      start: series.start,
      end: series.end,
    },
    undo: {
      recurrence: series.recurrence,
      start: series.start,
      end: series.end,
    },
  };
  if (request.kind === "remove") return [ending];
  return [
    ending,
    {
      kind: "insert",
      fields: followingSeries({
        patch: request.patch,
        occurrence: event,
        series,
        occurrencesBefore,
      }),
    },
  ];
}

/**
 * Whether splitting needs to know how many occurrences come before the
 * event: a series ending after a count passes the rest to the new series.
 */
export function needsOccurrenceCount({
  request,
  recurringScope,
  event,
  series,
}: {
  request: EventChangeRequest;
  recurringScope: RecurringScope;
  event: GoogleCalendarEvent;
  series: GoogleCalendarEvent | undefined;
}): boolean {
  return (
    request.kind === "edit" &&
    recurringScope === "following" &&
    isOccurrence(event) &&
    series !== undefined &&
    !isFirstOccurrence(event, series) &&
    endsAfterCount(series)
  );
}
