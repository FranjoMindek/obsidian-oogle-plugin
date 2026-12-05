import type {
  GoogleCalendarEvent,
  GoogleCalendarEventPatch,
  NewGoogleCalendarEvent,
} from "../../../../src/google/calendar/google-calendar-client.ts";
import type { CalendarClient } from "../../../../src/google/calendar/view/calendar-event-changes.ts";
import { withPatch } from "../../../../src/google/calendar/view/calendar-event-edits.ts";

type CalendarClientMethod = keyof CalendarClient;

/** A call the client got, without the calendar id. */
export type CalendarClientCall =
  | { method: "listEvents" }
  | { method: "getEvent"; eventId: string }
  | { method: "countOccurrencesBefore"; seriesId: string }
  | { method: "insertEvent"; fields: NewGoogleCalendarEvent }
  | { method: "patchEvent"; eventId: string; patch: GoogleCalendarEventPatch }
  | { method: "deleteEvent"; eventId: string; notifyGuests: boolean };

/**
 * One account's calendar in memory. Listing returns the events as given,
 * occurrences included; it doesn't expand series. Writes change what is
 * listed and fetched.
 */
export class InMemoryCalendarClient implements CalendarClient {
  readonly calls: CalendarClientCall[] = [];
  /** What `countOccurrencesBefore` answers. */
  occurrencesBefore = 0;
  private events: GoogleCalendarEvent[] = [];
  /** Series, fetched by id but not listed. */
  private readonly series = new Map<string, GoogleCalendarEvent>();
  private readonly failures = new Set<CalendarClientMethod>();
  private insertedCount = 0;

  constructor({
    events = [],
    series = [],
  }: {
    events?: GoogleCalendarEvent[];
    series?: GoogleCalendarEvent[];
  } = {}) {
    this.events = [...events];
    for (const one of series) this.series.set(one.id, one);
  }

  /** The next call of `method` fails. */
  failNext(method: CalendarClientMethod): void {
    this.failures.add(method);
  }

  /** The calls that change something in Google. */
  writes(): CalendarClientCall[] {
    return this.calls.filter(({ method }) =>
      ["insertEvent", "patchEvent", "deleteEvent"].includes(method),
    );
  }

  stored(eventId: string): GoogleCalendarEvent | undefined {
    return (
      this.series.get(eventId) ?? this.events.find(({ id }) => id === eventId)
    );
  }

  listEvents(): Promise<GoogleCalendarEvent[]> {
    this.record({ method: "listEvents" });
    return Promise.resolve([...this.events]);
  }

  getEvent({
    eventId,
  }: {
    eventId: string;
  }): Promise<GoogleCalendarEvent | undefined> {
    this.record({ method: "getEvent", eventId });
    return Promise.resolve(this.stored(eventId));
  }

  countOccurrencesBefore({ seriesId }: { seriesId: string }): Promise<number> {
    this.record({ method: "countOccurrencesBefore", seriesId });
    return Promise.resolve(this.occurrencesBefore);
  }

  insertEvent({
    calendarId,
    fields,
  }: {
    calendarId: string;
    fields: NewGoogleCalendarEvent;
  }): Promise<GoogleCalendarEvent> {
    this.record({ method: "insertEvent", fields });
    const event: GoogleCalendarEvent = {
      id: `new-${++this.insertedCount}`,
      calendarId,
      attendees: [],
      organizedBySelf: true,
      reminders: { useDefault: true, overrides: [] },
      recurrence: [],
      ...fields,
    };
    this.events.push(event);
    return Promise.resolve(event);
  }

  patchEvent({
    eventId,
    patch,
  }: {
    eventId: string;
    patch: GoogleCalendarEventPatch;
  }): Promise<GoogleCalendarEvent> {
    this.record({ method: "patchEvent", eventId, patch });
    const existing = this.stored(eventId);
    if (!existing) return Promise.reject(new Error(`No event ${eventId}`));
    const updated = withPatch(existing, patch);
    if (this.series.has(eventId)) this.series.set(eventId, updated);
    this.events = this.events.map((event) =>
      event.id === eventId ? updated : event,
    );
    return Promise.resolve(updated);
  }

  deleteEvent({
    eventId,
    notifyGuests,
  }: {
    eventId: string;
    notifyGuests: boolean;
  }): Promise<void> {
    this.record({ method: "deleteEvent", eventId, notifyGuests });
    this.series.delete(eventId);
    this.events = this.events.filter(
      (event) => event.id !== eventId && event.recurringEventId !== eventId,
    );
    return Promise.resolve();
  }

  /** Records the call, then throws if it was set to fail. */
  private record(call: CalendarClientCall): void {
    this.calls.push(call);
    if (this.failures.delete(call.method)) {
      throw new Error(`${call.method} failed`);
    }
  }
}
