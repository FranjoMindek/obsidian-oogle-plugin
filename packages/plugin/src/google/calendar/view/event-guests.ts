import type {
  GoogleAttendeeResponse,
  GoogleCalendar,
  GoogleCalendarEvent,
  GoogleEventAttendee,
} from "../google-calendar-client.ts";

/** Organizers edit the guest list; guests only reply. */
export function canEditGuests(
  event: GoogleCalendarEvent,
  calendar: GoogleCalendar,
): boolean {
  return (
    calendar.canEditEvents &&
    (event.attendees.length === 0 || event.organizedBySelf)
  );
}

/** The signed in user's reply, if they are a guest. */
export function ownResponse(
  attendees: readonly GoogleEventAttendee[],
): GoogleAttendeeResponse | undefined {
  return attendees.find(({ self }) => self)?.responseStatus;
}

export function withOwnResponse(
  attendees: readonly GoogleEventAttendee[],
  response: GoogleAttendeeResponse,
): GoogleEventAttendee[] {
  return attendees.map((attendee) =>
    attendee.self ? { ...attendee, responseStatus: response } : attendee,
  );
}

/** `undefined` for something that isn't an email, or a guest already there. */
export function withAddedGuest(
  attendees: readonly GoogleEventAttendee[],
  email: string,
): GoogleEventAttendee[] | undefined {
  const trimmed = email.trim();
  if (!EMAIL.test(trimmed)) return undefined;
  if (
    attendees.some(
      (attendee) => attendee.email.toLowerCase() === trimmed.toLowerCase(),
    )
  ) {
    return undefined;
  }
  return [
    ...attendees,
    {
      email: trimmed,
      responseStatus: "needsAction",
      self: false,
      organizer: false,
      optional: false,
    },
  ];
}

export function withoutGuest(
  attendees: readonly GoogleEventAttendee[],
  email: string,
): GoogleEventAttendee[] {
  return attendees.filter((attendee) => attendee.email !== email);
}

/** Organizer first, then who said yes, maybe, no, and who hasn't replied. */
export function sortedGuests(
  attendees: readonly GoogleEventAttendee[],
): GoogleEventAttendee[] {
  return [...attendees].sort(
    (a, b) =>
      Number(b.organizer) - Number(a.organizer) ||
      RESPONSE_ORDER[a.responseStatus] - RESPONSE_ORDER[b.responseStatus] ||
      (a.displayName ?? a.email).localeCompare(b.displayName ?? b.email),
  );
}

const RESPONSE_ORDER: Record<GoogleAttendeeResponse, number> = {
  accepted: 0,
  tentative: 1,
  declined: 2,
  needsAction: 3,
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
