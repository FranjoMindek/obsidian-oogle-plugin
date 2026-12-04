import { describe, expect, it } from "vitest";
import type {
  GoogleCalendar,
  GoogleCalendarEvent,
  GoogleEventAttendee,
} from "../../../../src/google/calendar/google-calendar-client.ts";
import {
  descriptionHasHtml,
  htmlToPlainText,
} from "../../../../src/google/calendar/view/event-description.ts";
import {
  canEditGuests,
  ownResponse,
  sortedGuests,
  withAddedGuest,
  withOwnResponse,
  withoutGuest,
} from "../../../../src/google/calendar/view/event-guests.ts";
import {
  effectiveReminders,
  reminderLabel,
  withAddedReminder,
  withoutReminder,
} from "../../../../src/google/calendar/view/event-reminders.ts";

describe("guests", () => {
  it("lets organizers edit guests, not guests themselves", () => {
    expect(canEditGuests(EVENT, CALENDAR)).toBe(true);
    expect(canEditGuests({ ...EVENT, organizedBySelf: false }, CALENDAR)).toBe(
      false,
    );
    expect(canEditGuests(EVENT, { ...CALENDAR, canEditEvents: false })).toBe(
      false,
    );
  });

  it("changes only the user's own reply", () => {
    const replied = withOwnResponse(GUESTS, "declined");
    expect(ownResponse(replied)).toBe("declined");
    expect(replied.find(({ email }) => email === BOB.email)).toEqual(BOB);
  });

  it("adds valid new guests only", () => {
    expect(withAddedGuest(GUESTS, " carol@example.com ")?.at(-1)).toMatchObject(
      {
        email: "carol@example.com",
        responseStatus: "needsAction",
      },
    );
    expect(withAddedGuest(GUESTS, "BOB@example.com")).toBeUndefined();
    expect(withAddedGuest(GUESTS, "not an email")).toBeUndefined();
    expect(withoutGuest(GUESTS, BOB.email)).toEqual([ADA]);
  });

  it("sorts the organizer first, then by reply", () => {
    expect(
      sortedGuests([
        BOB,
        ADA,
        { ...BOB, email: "z@x.io", responseStatus: "accepted" },
      ]).map(({ email }) => email),
    ).toEqual(["ada@example.com", "z@x.io", "bob@example.com"]);
  });
});

describe("reminders", () => {
  it("uses the calendar's defaults until the event has its own", () => {
    expect(effectiveReminders(EVENT, CALENDAR)).toEqual([
      { method: "popup", minutes: 10 },
    ]);
  });

  it("adds to the defaults, sorted, without duplicates", () => {
    expect(withAddedReminder(EVENT, CALENDAR, 60)).toEqual({
      useDefault: false,
      overrides: [
        { method: "popup", minutes: 10 },
        { method: "popup", minutes: 60 },
      ],
    });
    expect(withAddedReminder(EVENT, CALENDAR, 10)).toBeUndefined();
  });

  it("removes one reminder", () => {
    expect(
      withoutReminder(EVENT, CALENDAR, { method: "popup", minutes: 10 }),
    ).toEqual({ useDefault: false, overrides: [] });
  });

  it("labels reminders", () => {
    expect([0, 1, 10, 60, 90, 1440, 2880, 10080].map(reminderLabel)).toEqual([
      "At start",
      "1 minute before",
      "10 minutes before",
      "1 hour before",
      "90 minutes before",
      "1 day before",
      "2 days before",
      "1 week before",
    ]);
  });
});

describe("descriptions", () => {
  it("detects HTML", () => {
    expect(descriptionHasHtml("Bring <b>snacks</b>")).toBe(true);
    expect(descriptionHasHtml("2 < 3 and 4 > 1")).toBe(false);
  });

  it("turns HTML into plain text, keeping links", () => {
    expect(
      htmlToPlainText(
        'Agenda:<br><ul><li>Intro</li><li>Q&amp;A</li></ul><p>See <a href="https://x.io/doc">the doc</a></p>',
      ),
    ).toBe("Agenda:\n- Intro\n- Q&A\n\nSee the doc (https://x.io/doc)");
    expect(htmlToPlainText('<a href="https://x.io">https://x.io</a>')).toBe(
      "https://x.io",
    );
  });
});

const ADA: GoogleEventAttendee = {
  email: "ada@example.com",
  responseStatus: "accepted",
  self: true,
  organizer: true,
  optional: false,
};
const BOB: GoogleEventAttendee = {
  email: "bob@example.com",
  responseStatus: "needsAction",
  self: false,
  organizer: false,
  optional: false,
};
const GUESTS = [ADA, BOB];

const CALENDAR: GoogleCalendar = {
  id: "c1",
  summary: "Ada",
  primary: true,
  canEditEvents: true,
  showsOnlyFreeBusy: false,
  defaultReminders: [{ method: "popup", minutes: 10 }],
};

const EVENT: GoogleCalendarEvent = {
  id: "e1",
  calendarId: "c1",
  summary: "Retro",
  description: "",
  location: "",
  start: { kind: "timed", instant: new Date(2026, 11, 3, 10) },
  end: { kind: "timed", instant: new Date(2026, 11, 3, 11) },
  attendees: GUESTS,
  organizedBySelf: true,
  reminders: { useDefault: true, overrides: [] },
  recurrence: [],
};
