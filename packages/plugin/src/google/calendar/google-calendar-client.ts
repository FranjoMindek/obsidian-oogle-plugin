import * as v from "valibot";
import type { HttpClient } from "../../shared/types.ts";
import { GoogleApi, GoogleApiError } from "../google-api.ts";
import {
  arrayOfValid,
  optionalText,
  parseOrUndefined,
  textOrEmpty,
} from "../../shared/valibot.ts";

export interface GoogleCalendar {
  id: string;
  /** The calendar's name. */
  summary: string;
  /** Google's color for it, `#rrggbb`. */
  backgroundColor?: string | undefined;
  primary: boolean;
  /** Owners and writers can edit events; readers only see them. */
  canEditEvents: boolean;
  /** Free/busy readers only see when events are, not what they are. */
  showsOnlyFreeBusy: boolean;
  /** Reminders of events that use the calendar's defaults. */
  defaultReminders: GoogleEventReminder[];
}

export type GoogleAttendeeResponse =
  "needsAction" | "accepted" | "declined" | "tentative";

export interface GoogleEventAttendee {
  email: string;
  displayName?: string | undefined;
  responseStatus: GoogleAttendeeResponse;
  /** The signed in user. */
  self: boolean;
  organizer: boolean;
  optional: boolean;
}

export interface GoogleEventReminder {
  method: "popup" | "email";
  /** Before the start. */
  minutes: number;
}

export interface GoogleEventReminders {
  /** Use the calendar's default reminders instead of `overrides`. */
  useDefault: boolean;
  overrides: GoogleEventReminder[];
}

/**
 * An event's start or end. All-day events use dates, with the end date
 * exclusive; timed events use exact instants.
 */
export type GoogleCalendarEventTime =
  { kind: "all-day"; day: string } | { kind: "timed"; instant: Date };

export interface GoogleCalendarEvent {
  id: string;
  calendarId: string;
  summary: string;
  description: string;
  location: string;
  start: GoogleCalendarEventTime;
  /** Exclusive: an all-day event on the 3rd ends on the 4th. */
  end: GoogleCalendarEventTime;
  /** Google's event color, `1` to `11`, overriding the calendar's. */
  colorId?: string | undefined;
  /** The event in Google Calendar. */
  htmlLink?: string | undefined;
  attendees: GoogleEventAttendee[];
  /** Whether the signed in user organizes it; attendees can't edit guests. */
  organizedBySelf: boolean;
  reminders: GoogleEventReminders;
  /** Google Meet link. */
  hangoutLink?: string | undefined;
  /**
   * A series' repeat rules (`RRULE:...`, `EXDATE:...`); empty for single
   * events and for occurrences, which point to their series instead.
   */
  recurrence: string[];
  /** For an occurrence of a series: the series' id. */
  recurringEventId?: string | undefined;
  /** For an occurrence: when the series has it, before any move. */
  originalStart?: GoogleCalendarEventTime | undefined;
}

/** The fields Oogle edits. */
export interface GoogleCalendarEventPatch {
  summary?: string;
  description?: string;
  location?: string;
  start?: GoogleCalendarEventTime;
  end?: GoogleCalendarEventTime;
  /** The whole guest list; Google emails guests about the change. */
  attendees?: GoogleEventAttendee[];
  reminders?: GoogleEventReminders;
  /** Repeat rules; an empty list stops repeating. */
  recurrence?: string[];
}

/** What a new event needs, and what it can have. */
export type NewGoogleCalendarEvent = Required<
  Pick<
    GoogleCalendarEventPatch,
    "summary" | "description" | "location" | "start" | "end"
  >
> &
  Pick<GoogleCalendarEventPatch, "attendees" | "reminders" | "recurrence">;

/** One account's calendars and events. */
export class GoogleCalendarClient {
  private readonly api: GoogleApi;

  constructor({
    http,
  }: {
    /** Already sends the account's access token, see `withAccessToken`. */
    http: HttpClient;
  }) {
    this.api = new GoogleApi({
      apiName: "Google Calendar",
      http,
      pageSize: 250,
    });
  }

  /** The calendars in the user's calendar list, primary first. */
  public async listCalendars(): Promise<GoogleCalendar[]> {
    const calendars = await this.api.getAllPages({
      url: new URL(`${GOOGLE_CALENDAR_API_URL}/users/me/calendarList`),
      parseItem: parseGoogleCalendar,
    });
    return calendars.sort((a, b) => Number(b.primary) - Number(a.primary));
  }

  /**
   * Events overlapping `[timeMin, timeMax)`, with recurring events expanded
   * into their occurrences. Cancelled events are left out.
   */
  public listEvents({
    calendarId,
    timeMin,
    timeMax,
  }: {
    calendarId: string;
    timeMin: Date;
    timeMax: Date;
  }): Promise<GoogleCalendarEvent[]> {
    const url = new URL(eventsUrl(calendarId));
    url.searchParams.set("timeMin", timeMin.toISOString());
    url.searchParams.set("timeMax", timeMax.toISOString());
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("orderBy", "startTime");
    return this.api.getAllPages({
      url,
      parseItem: (item) => parseGoogleCalendarEvent(item, calendarId),
    });
  }

  /** An event or a series by id, `undefined` when it's gone. */
  public async getEvent({
    calendarId,
    eventId,
  }: {
    calendarId: string;
    eventId: string;
  }): Promise<GoogleCalendarEvent | undefined> {
    try {
      const json = await this.api.requestJson({
        url: `${eventsUrl(calendarId)}/${encodeURIComponent(eventId)}`,
      });
      return parseGoogleCalendarEvent(json, calendarId);
    } catch (error) {
      if (error instanceof GoogleApiError && error.isGone) {
        return undefined;
      }
      throw error;
    }
  }

  /**
   * How many occurrences a series has before `before`, deleted ones too, as
   * a repeat count counts them.
   */
  public async countOccurrencesBefore({
    calendarId,
    seriesId,
    before,
  }: {
    calendarId: string;
    seriesId: string;
    before: Date;
  }): Promise<number> {
    const url = new URL(
      `${eventsUrl(calendarId)}/${encodeURIComponent(seriesId)}/instances`,
    );
    url.searchParams.set("showDeleted", "true");
    url.searchParams.set("timeMax", before.toISOString());
    const occurrences = await this.api.getAllPages({
      url,
      parseItem: () => true,
    });
    return occurrences.length;
  }

  /** Creates an event; returns it as Google stored it. */
  public async insertEvent({
    calendarId,
    fields,
  }: {
    calendarId: string;
    fields: NewGoogleCalendarEvent;
  }): Promise<GoogleCalendarEvent> {
    const url = new URL(eventsUrl(calendarId));
    // Like Google Calendar, guests get an invitation.
    if (fields.attendees?.length) url.searchParams.set("sendUpdates", "all");
    const json = await this.api.requestJson({
      url: url.href,
      method: "POST",
      jsonBody: {
        summary: fields.summary,
        description: fields.description,
        location: fields.location,
        start: newEventTimeBody(fields.start),
        end: newEventTimeBody(fields.end),
        ...(fields.attendees
          ? { attendees: attendeesBody(fields.attendees) }
          : {}),
        ...(fields.reminders ? { reminders: fields.reminders } : {}),
        ...(fields.recurrence?.length ? { recurrence: fields.recurrence } : {}),
      },
    });
    const event = parseGoogleCalendarEvent(json, calendarId);
    if (!event) throw this.api.malformedAnswer("the event");
    return event;
  }

  /**
   * Deletes an event, emailing guests that it's cancelled when asked. An
   * event that is already gone counts as deleted.
   */
  public async deleteEvent({
    calendarId,
    eventId,
    notifyGuests,
  }: {
    calendarId: string;
    eventId: string;
    notifyGuests: boolean;
  }): Promise<void> {
    const url = new URL(
      `${eventsUrl(calendarId)}/${encodeURIComponent(eventId)}`,
    );
    url.searchParams.set("sendUpdates", notifyGuests ? "all" : "none");
    try {
      await this.api.requestJson({ url: url.href, method: "DELETE" });
    } catch (error) {
      if (error instanceof GoogleApiError && error.isGone) return;
      throw error;
    }
  }

  /** Returns the event as Google stored it. */
  public async patchEvent({
    calendarId,
    eventId,
    patch,
  }: {
    calendarId: string;
    eventId: string;
    patch: GoogleCalendarEventPatch;
  }): Promise<GoogleCalendarEvent> {
    const url = new URL(
      `${eventsUrl(calendarId)}/${encodeURIComponent(eventId)}`,
    );
    // Like Google Calendar, guests hear about changes to the guest list.
    if (patch.attendees) url.searchParams.set("sendUpdates", "all");
    const json = await this.api.requestJson({
      url: url.href,
      method: "PATCH",
      jsonBody: googleEventPatchBody(patch),
    });
    const event = parseGoogleCalendarEvent(json, calendarId);
    if (!event) throw this.api.malformedAnswer("the event");
    return event;
  }
}

/** Google's fixed event colors, by `colorId`. */
export const GOOGLE_EVENT_COLORS: Record<string, string> = {
  "1": "#7986cb",
  "2": "#33b679",
  "3": "#8e24aa",
  "4": "#e67c73",
  "5": "#f6bf26",
  "6": "#f4511e",
  "7": "#039be5",
  "8": "#616161",
  "9": "#3f51b5",
  "10": "#0b8043",
  "11": "#d50000",
};

function eventsUrl(calendarId: string): string {
  return `${GOOGLE_CALENDAR_API_URL}/calendars/${encodeURIComponent(calendarId)}/events`;
}

function googleEventPatchBody(
  patch: GoogleCalendarEventPatch,
): Record<string, unknown> {
  return {
    ...(patch.summary === undefined ? {} : { summary: patch.summary }),
    ...(patch.description === undefined
      ? {}
      : { description: patch.description }),
    ...(patch.location === undefined ? {} : { location: patch.location }),
    ...(patch.start ? { start: googleEventTimeBody(patch.start) } : {}),
    ...(patch.end ? { end: googleEventTimeBody(patch.end) } : {}),
    ...(patch.attendees ? { attendees: attendeesBody(patch.attendees) } : {}),
    ...(patch.reminders ? { reminders: patch.reminders } : {}),
    ...(patch.recurrence ? { recurrence: patch.recurrence } : {}),
  };
}

function attendeesBody(
  attendees: readonly GoogleEventAttendee[],
): Record<string, unknown>[] {
  return attendees.map((attendee) => ({
    email: attendee.email,
    responseStatus: attendee.responseStatus,
    ...(attendee.optional ? { optional: true } : {}),
  }));
}

/**
 * Timed events carry the device's time zone: Google needs one to repeat
 * them, and it keeps them at the same local time across daylight saving.
 */
function newEventTimeBody(
  time: GoogleCalendarEventTime,
): Record<string, string> {
  return time.kind === "all-day"
    ? { date: time.day }
    : { dateTime: time.instant.toISOString(), timeZone: localTimeZone() };
}

/** Clears the other field, so an event can switch between all-day and timed. */
function googleEventTimeBody(
  time: GoogleCalendarEventTime,
): Record<string, string | null> {
  return time.kind === "all-day"
    ? { date: time.day, dateTime: null }
    : {
        dateTime: time.instant.toISOString(),
        timeZone: localTimeZone(),
        date: null,
      };
}

function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function parseGoogleCalendar(item: unknown): GoogleCalendar | undefined {
  return parseOrUndefined(GOOGLE_CALENDAR_SCHEMA, item);
}

/** `undefined` for cancelled events and ones without a usable time. */
export function parseGoogleCalendarEvent(
  item: unknown,
  calendarId: string,
): GoogleCalendarEvent | undefined {
  const event = parseOrUndefined(GOOGLE_EVENT_SCHEMA, item);
  if (!event || event.status === "cancelled") return undefined;
  const { status: _status, ...fields } = event;
  return { ...fields, calendarId };
}

const REMINDER_SCHEMA = v.object({
  method: v.picklist(["popup", "email"]),
  minutes: v.number(),
});

const GOOGLE_CALENDAR_SCHEMA = v.pipe(
  v.object({
    id: v.string(),
    summary: optionalText,
    backgroundColor: optionalText,
    primary: v.optional(v.unknown()),
    accessRole: v.optional(v.unknown()),
    defaultReminders: arrayOfValid(REMINDER_SCHEMA),
  }),
  v.transform((calendar): GoogleCalendar => ({
    id: calendar.id,
    summary: calendar.summary ?? calendar.id,
    backgroundColor: calendar.backgroundColor,
    primary: calendar.primary === true,
    canEditEvents:
      calendar.accessRole === "owner" || calendar.accessRole === "writer",
    showsOnlyFreeBusy: calendar.accessRole === "freeBusyReader",
    defaultReminders: calendar.defaultReminders,
  })),
);

/** `dateTime` for timed events, `date` for all-day ones. */
const EVENT_TIME_SCHEMA = v.union([
  v.pipe(
    v.object({ dateTime: v.string() }),
    v.transform(({ dateTime }) => new Date(dateTime)),
    v.check((instant) => !Number.isNaN(instant.getTime())),
    v.transform((instant): GoogleCalendarEventTime => ({
      kind: "timed",
      instant,
    })),
  ),
  v.pipe(
    v.object({ date: v.string() }),
    v.transform(({ date }): GoogleCalendarEventTime => ({
      kind: "all-day",
      day: date,
    })),
  ),
]);

const ATTENDEE_SCHEMA = v.pipe(
  v.object({
    email: v.string(),
    displayName: optionalText,
    responseStatus: v.fallback(
      v.picklist(["needsAction", "accepted", "declined", "tentative"]),
      "needsAction",
    ),
    self: v.optional(v.unknown()),
    organizer: v.optional(v.unknown()),
    optional: v.optional(v.unknown()),
  }),
  v.transform((attendee): GoogleEventAttendee => ({
    email: attendee.email,
    displayName: attendee.displayName,
    responseStatus: attendee.responseStatus,
    self: attendee.self === true,
    organizer: attendee.organizer === true,
    optional: attendee.optional === true,
  })),
);

/** Missing reminders mean the calendar's defaults. */
const REMINDERS_SCHEMA = v.fallback(
  v.pipe(
    v.object({
      useDefault: v.optional(v.unknown()),
      overrides: arrayOfValid(REMINDER_SCHEMA),
    }),
    v.transform(({ useDefault, overrides }): GoogleEventReminders => ({
      useDefault: useDefault !== false,
      overrides,
    })),
  ),
  () => ({ useDefault: true, overrides: [] }),
);

const GOOGLE_EVENT_SCHEMA = v.pipe(
  v.object({
    id: v.string(),
    status: v.optional(v.unknown()),
    start: EVENT_TIME_SCHEMA,
    end: EVENT_TIME_SCHEMA,
    summary: textOrEmpty,
    description: textOrEmpty,
    location: textOrEmpty,
    colorId: optionalText,
    htmlLink: optionalText,
    attendees: arrayOfValid(ATTENDEE_SCHEMA),
    organizer: v.fallback(v.object({ self: v.optional(v.unknown()) }), () => ({
      self: undefined,
    })),
    reminders: REMINDERS_SCHEMA,
    hangoutLink: optionalText,
    recurrence: arrayOfValid(v.string()),
    recurringEventId: optionalText,
    originalStartTime: v.fallback(v.optional(EVENT_TIME_SCHEMA), undefined),
  }),
  v.transform(({ organizer, originalStartTime, ...event }) => ({
    ...event,
    organizedBySelf: organizer.self === true,
    originalStart: originalStartTime,
  })),
);

const GOOGLE_CALENDAR_API_URL = "https://www.googleapis.com/calendar/v3";
