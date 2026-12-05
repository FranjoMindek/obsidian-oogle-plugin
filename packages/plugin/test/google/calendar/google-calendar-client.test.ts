import { beforeEach, describe, expect, it } from "vitest";
import {
  GoogleCalendarClient,
  parseGoogleCalendarEvent,
} from "../../../src/google/calendar/google-calendar-client.ts";
import { withAccessToken } from "../../../src/google/google-api.ts";
import { FakeHttpClient } from "../fake-http-client.ts";

let google: FakeHttpClient;

beforeEach(() => {
  google = new FakeHttpClient();
});

describe("GoogleCalendarClient", () => {
  it("lists calendars, primary first", async () => {
    google.respond("GET", `${API}/users/me/calendarList`, {
      status: 200,
      json: {
        items: [
          {
            id: "work",
            summary: "Work",
            backgroundColor: "#33b679",
            accessRole: "reader",
          },
          {
            id: "ada@example.com",
            summary: "Ada",
            primary: true,
            accessRole: "owner",
          },
          { summary: "no id" },
        ],
      },
    });

    const calendars = await new GoogleCalendarClient({
      http: withAccessToken(google.http, () => Promise.resolve("a1")),
    }).listCalendars();

    expect(calendars.map(({ id }) => id)).toEqual(["ada@example.com", "work"]);
    expect(calendars[1]?.backgroundColor).toBe("#33b679");
    expect(calendars.map(({ canEditEvents }) => canEditEvents)).toEqual([
      true,
      false,
    ]);
  });

  it("lists expanded events in a range", async () => {
    google.respond("GET", `${API}/calendars/ada%40example.com/events`, {
      status: 200,
      json: { items: [] },
    });

    await new GoogleCalendarClient({
      http: withAccessToken(google.http, () => Promise.resolve("a1")),
    }).listEvents({
      calendarId: "ada@example.com",
      timeMin: new Date("2026-11-30T00:00:00.000Z"),
      timeMax: new Date("2026-12-07T00:00:00.000Z"),
    });

    const url = new URL(google.requests.at(-1)?.url ?? "");
    expect(url.pathname).toBe(
      "/calendar/v3/calendars/ada%40example.com/events",
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      timeMin: "2026-11-30T00:00:00.000Z",
      timeMax: "2026-12-07T00:00:00.000Z",
      singleEvents: "true",
      orderBy: "startTime",
    });
  });

  it("patches times, clearing the other kind", async () => {
    google.respond("PATCH", `${API}/calendars/c1/events/e1`, {
      status: 200,
      json: {
        id: "e1",
        start: { date: "2026-12-03" },
        end: { date: "2026-12-04" },
      },
    });

    await new GoogleCalendarClient({
      http: withAccessToken(google.http, () => Promise.resolve("a1")),
    }).patchEvent({
      calendarId: "c1",
      eventId: "e1",
      patch: {
        start: { kind: "all-day", day: "2026-12-03" },
        end: { kind: "all-day", day: "2026-12-04" },
      },
    });

    expect(google.requests.at(-1)).toMatchObject({
      method: "PATCH",
      body: {
        json: {
          start: { date: "2026-12-03", dateTime: null },
          end: { date: "2026-12-04", dateTime: null },
        },
      },
    });
  });
});

describe("guest changes", () => {
  it("send updates to guests, with only the fields Google takes", async () => {
    google.respond("PATCH", `${API}/calendars/c1/events/e1?sendUpdates=all`, {
      status: 200,
      json: {
        id: "e1",
        start: { date: "2026-12-03" },
        end: { date: "2026-12-04" },
      },
    });

    await new GoogleCalendarClient({
      http: withAccessToken(google.http, () => Promise.resolve("a1")),
    }).patchEvent({
      calendarId: "c1",
      eventId: "e1",
      patch: {
        attendees: [
          {
            email: "bob@example.com",
            displayName: "Bob",
            responseStatus: "needsAction",
            self: false,
            organizer: false,
            optional: false,
          },
        ],
      },
    });

    const request = google.requests.at(-1);
    expect(new URL(request?.url ?? "").searchParams.get("sendUpdates")).toBe(
      "all",
    );
    expect(request?.body).toEqual({
      json: {
        attendees: [
          { email: "bob@example.com", responseStatus: "needsAction" },
        ],
      },
    });
  });
});

describe("deleteEvent", () => {
  it("tells guests and treats a gone event as deleted", async () => {
    google.respond("DELETE", `${API}/calendars/c1/events/e1?sendUpdates=all`, {
      status: 410,
      json: undefined,
    });

    await expect(
      new GoogleCalendarClient({
        http: withAccessToken(google.http, () => Promise.resolve("a1")),
      }).deleteEvent({ calendarId: "c1", eventId: "e1", notifyGuests: true }),
    ).resolves.toBeUndefined();

    const request = google.requests.at(-1);
    expect(request?.method).toBe("DELETE");
    expect(request?.url).toBe(
      "https://www.googleapis.com/calendar/v3/calendars/c1/events/e1?sendUpdates=all",
    );
  });

  it("reports other failures", async () => {
    google.respond("DELETE", `${API}/calendars/c1/events/e1?sendUpdates=none`, {
      status: 403,
      json: undefined,
    });
    await expect(
      new GoogleCalendarClient({
        http: withAccessToken(google.http, () => Promise.resolve("a1")),
      }).deleteEvent({ calendarId: "c1", eventId: "e1", notifyGuests: false }),
    ).rejects.toThrow("403");
    expect(google.requests.at(-1)?.url).toContain("sendUpdates=none");
  });
});

describe("insertEvent", () => {
  it("posts only the fields of the event's kind", async () => {
    google.respond("POST", `${API}/calendars/c1/events`, {
      status: 200,
      json: {
        id: "e1",
        start: { dateTime: "2026-12-03T09:00:00.000Z" },
        end: { dateTime: "2026-12-03T10:00:00.000Z" },
      },
    });

    await new GoogleCalendarClient({
      http: withAccessToken(google.http, () => Promise.resolve("a1")),
    }).insertEvent({
      calendarId: "c1",
      fields: {
        summary: "Retro",
        description: "",
        location: "",
        start: { kind: "timed", instant: new Date("2026-12-03T09:00:00.000Z") },
        end: { kind: "timed", instant: new Date("2026-12-03T10:00:00.000Z") },
      },
    });

    expect(google.requests.at(-1)).toMatchObject({
      url: "https://www.googleapis.com/calendar/v3/calendars/c1/events",
      method: "POST",
      body: {
        json: {
          summary: "Retro",
          start: { dateTime: "2026-12-03T09:00:00.000Z" },
          end: { dateTime: "2026-12-03T10:00:00.000Z" },
        },
      },
    });
  });
});

describe("parseGoogleCalendarEvent", () => {
  it("reads timed and all-day events and skips cancelled ones", () => {
    expect(
      parseGoogleCalendarEvent(
        {
          id: "e1",
          summary: "Standup",
          start: { dateTime: "2026-12-03T09:15:00+01:00" },
          end: { dateTime: "2026-12-03T09:30:00+01:00" },
          colorId: "5",
        },
        "c1",
      ),
    ).toMatchObject({
      id: "e1",
      calendarId: "c1",
      summary: "Standup",
      start: { kind: "timed", instant: new Date("2026-12-03T08:15:00.000Z") },
      colorId: "5",
    });
    expect(
      parseGoogleCalendarEvent(
        { id: "e2", status: "cancelled", start: {}, end: {} },
        "c1",
      ),
    ).toBeUndefined();
  });
});

describe("repeating events", () => {
  it("creates them with a rule and the device's time zone", async () => {
    google.respond("POST", `${API}/calendars/c1/events`, {
      status: 200,
      json: {
        id: "s1",
        start: { dateTime: "2026-12-01T09:00:00.000Z" },
        end: { dateTime: "2026-12-01T10:00:00.000Z" },
        recurrence: ["RRULE:FREQ=DAILY"],
      },
    });

    const created = await new GoogleCalendarClient({
      http: withAccessToken(google.http, () => Promise.resolve("a1")),
    }).insertEvent({
      calendarId: "c1",
      fields: {
        summary: "Standup",
        description: "",
        location: "",
        start: { kind: "timed", instant: new Date("2026-12-01T09:00:00.000Z") },
        end: { kind: "timed", instant: new Date("2026-12-01T10:00:00.000Z") },
        recurrence: ["RRULE:FREQ=DAILY"],
      },
    });

    expect(google.requests.at(-1)).toMatchObject({
      body: {
        json: {
          start: {
            dateTime: "2026-12-01T09:00:00.000Z",
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
          recurrence: ["RRULE:FREQ=DAILY"],
        },
      },
    });
    expect(created.recurrence).toEqual(["RRULE:FREQ=DAILY"]);
  });

  it("reads occurrences' series and original start", () => {
    expect(
      parseGoogleCalendarEvent(
        {
          id: "s1_20261215",
          start: { date: "2026-12-16" },
          end: { date: "2026-12-17" },
          recurringEventId: "s1",
          originalStartTime: { date: "2026-12-15" },
        },
        "c1",
      ),
    ).toMatchObject({
      recurrence: [],
      recurringEventId: "s1",
      originalStart: { kind: "all-day", day: "2026-12-15" },
    });
  });

  it("counts a series' occurrences before a time, deleted ones too", async () => {
    google.respond(
      "GET",
      `${API}/calendars/c1/events/s1/instances?showDeleted=true`,
      {
        status: 200,
        json: { items: [{ id: "a" }, { id: "b", status: "cancelled" }] },
      },
    );

    const count = await new GoogleCalendarClient({
      http: withAccessToken(google.http, () => Promise.resolve("a1")),
    }).countOccurrencesBefore({
      calendarId: "c1",
      seriesId: "s1",
      before: new Date("2026-12-15T09:00:00.000Z"),
    });

    const url = new URL(google.requests.at(-1)?.url ?? "");
    expect(count).toBe(2);
    expect(url.pathname).toBe("/calendar/v3/calendars/c1/events/s1/instances");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      showDeleted: "true",
      timeMax: "2026-12-15T09:00:00.000Z",
    });
  });

  it("treats a gone series as missing", async () => {
    google.respond("GET", `${API}/calendars/c1/events/s1`, {
      status: 404,
      json: {},
    });

    await expect(
      new GoogleCalendarClient({
        http: withAccessToken(google.http, () => Promise.resolve("a1")),
      }).getEvent({ calendarId: "c1", eventId: "s1" }),
    ).resolves.toBeUndefined();
  });
});

const API = "https://www.googleapis.com/calendar/v3";
