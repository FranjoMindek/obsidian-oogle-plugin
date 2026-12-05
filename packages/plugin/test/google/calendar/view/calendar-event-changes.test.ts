import { createRoot, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  GoogleCalendar,
  GoogleCalendarEvent,
} from "../../../../src/google/calendar/google-calendar-client.ts";
import {
  type CalendarEventChanges,
  createCalendarEventChanges,
  type EventRef,
} from "../../../../src/google/calendar/view/calendar-event-changes.ts";
import { untilValue } from "../../../../src/google/calendar/view/event-recurrence.ts";
import type { RecurringScope } from "../../../../src/google/calendar/view/recurring-event-changes.ts";
import { InMemoryCalendarClient } from "./in-memory-calendar-client.ts";

const ACCOUNT_EMAIL = "ada@example.com";

const calendar: GoogleCalendar = {
  id: "c1",
  summary: "Work",
  primary: true,
  canEditEvents: true,
  showsOnlyFreeBusy: false,
  defaultReminders: [],
};

const at = (day: number, hour: number, minute = 0) => ({
  kind: "timed" as const,
  instant: new Date(2026, 11, day, hour, minute),
});

const event = (
  fields: Partial<GoogleCalendarEvent> & Pick<GoogleCalendarEvent, "id">,
): GoogleCalendarEvent => ({
  calendarId: calendar.id,
  summary: "Standup",
  description: "",
  location: "",
  start: at(3, 9),
  end: at(3, 10),
  attendees: [],
  organizedBySelf: true,
  reminders: { useDefault: true, overrides: [] },
  recurrence: [],
  ...fields,
});

const single = event({ id: "e1", summary: "Lunch" });

/** Weekly on Tuesdays from December 1, 2026, 9:00 to 9:30. */
const series = event({
  id: "s1",
  start: at(1, 9),
  end: at(1, 9, 30),
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"],
});

const occurrenceOn = (day: number) =>
  event({
    id: `s1_202612${String(day).padStart(2, "0")}`,
    start: at(day, 9),
    end: at(day, 9, 30),
    recurringEventId: "s1",
    originalStart: at(day, 9),
  });

const firstOccurrence = occurrenceOn(1);
const occurrence = occurrenceOn(15);

/** The series' rule, ending the day before `occurrence`. */
const ENDED = [
  `RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=${untilValue("2026-12-14", false)}`,
];

const refOf = ({ id }: GoogleCalendarEvent): EventRef => ({
  accountEmail: ACCOUNT_EMAIL,
  calendarId: calendar.id,
  eventId: id,
});

/** Lets pending promises and Solid's updates run. */
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  flush();
};

const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

async function setUp({
  recurringScope = "this",
  recurrence = series.recurrence,
}: {
  recurringScope?: RecurringScope | Promise<RecurringScope | undefined>;
  recurrence?: string[];
} = {}) {
  const client = new InMemoryCalendarClient({
    events: [single, firstOccurrence, occurrence],
    series: [{ ...series, recurrence }],
  });
  const askRecurringScope = vi.fn(() => Promise.resolve(recurringScope));
  const reportFailure = vi.fn();
  const changes = createRoot((dispose) => {
    disposers.push(dispose);
    return createCalendarEventChanges({
      calendarClientFor: (email) =>
        email === ACCOUNT_EMAIL ? client : undefined,
      askRecurringScope,
      reportFailure,
    });
  });
  await changes.loadEvents({
    calendars: [{ accountEmail: ACCOUNT_EMAIL, calendar }],
    timeMin: new Date(2026, 11, 1),
    timeMax: new Date(2027, 0, 1),
  });
  flush();
  return { client, askRecurringScope, reportFailure, changes };
}

const shown = (changes: CalendarEventChanges, { id }: GoogleCalendarEvent) =>
  changes.events().find(({ event }) => event.id === id)?.event;

/** A promise to resolve from the test, e.g. an open recurringScope prompt. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

describe("CalendarEventChanges", () => {
  it("loads the events of the calendars", async () => {
    const { changes } = await setUp();
    expect(changes.events().map(({ event }) => event.id)).toEqual([
      "e1",
      "s1_20261201",
      "s1_20261215",
    ]);
  });

  it("saves an edit of a single event without asking", async () => {
    const { changes, client, askRecurringScope } = await setUp();

    const outcome = await changes.editEvent(refOf(single), {
      summary: "Brunch",
    });
    flush();

    expect(outcome).toBe("saved");
    expect(askRecurringScope).not.toHaveBeenCalled();
    expect(client.writes()).toEqual([
      { method: "patchEvent", eventId: "e1", patch: { summary: "Brunch" } },
    ]);
    expect(shown(changes, single)?.summary).toBe("Brunch");
  });

  it("shows an edit while Google saves it", async () => {
    const { changes } = await setUp();

    const saving = changes.editEvent(refOf(single), {
      start: at(4, 9),
      end: at(4, 10),
    });
    flush();

    expect(shown(changes, single)?.start).toEqual(at(4, 9));
    await saving;
    flush();
    expect(shown(changes, single)?.start).toEqual(at(4, 9));
  });

  it("puts a failed edit back and reports it", async () => {
    const { changes, client, reportFailure } = await setUp();
    client.failNext("patchEvent");

    const outcome = await changes.editEvent(refOf(single), {
      summary: "Brunch",
    });
    flush();

    expect(outcome).toBe("failed");
    expect(shown(changes, single)?.summary).toBe("Lunch");
    expect(reportFailure).toHaveBeenCalledWith(expect.any(Error), {
      action: "saving the event",
      notice: "Couldn't save Lunch.",
    });
  });

  it("edits only an occurrence", async () => {
    const { changes, client, askRecurringScope } = await setUp({
      recurringScope: "this",
    });

    const outcome = await changes.editEvent(refOf(occurrence), {
      summary: "Sync",
    });

    expect(outcome).toBe("saved");
    expect(askRecurringScope).toHaveBeenCalledWith([
      "this",
      "following",
      "all",
    ]);
    expect(client.writes()).toEqual([
      {
        method: "patchEvent",
        eventId: occurrence.id,
        patch: { summary: "Sync" },
      },
    ]);
  });

  it("edits an occurrence and the ones after by splitting the series", async () => {
    const { changes, client } = await setUp({ recurringScope: "following" });

    const outcome = await changes.editEvent(refOf(occurrence), {
      summary: "Sync",
    });

    expect(outcome).toBe("saved");
    expect(client.writes()).toMatchObject([
      { method: "patchEvent", eventId: "s1", patch: { recurrence: ENDED } },
      { method: "insertEvent", fields: { summary: "Sync", start: at(15, 9) } },
    ]);
  });

  it("edits the whole series from the first occurrence on", async () => {
    const { changes, client } = await setUp({ recurringScope: "following" });

    await changes.editEvent(refOf(firstOccurrence), { summary: "Sync" });

    expect(client.writes()).toEqual([
      { method: "patchEvent", eventId: "s1", patch: { summary: "Sync" } },
    ]);
  });

  it("edits all occurrences through the series", async () => {
    const { changes, client } = await setUp({ recurringScope: "all" });

    await changes.editEvent(refOf(occurrence), { summary: "Sync" });

    expect(client.writes()).toEqual([
      { method: "patchEvent", eventId: "s1", patch: { summary: "Sync" } },
    ]);
  });

  it("doesn't offer a new rule for just one occurrence", async () => {
    const { changes, askRecurringScope } = await setUp({
      recurringScope: "all",
    });

    await changes.editEvent(refOf(occurrence), {
      recurrence: ["RRULE:FREQ=DAILY"],
    });

    expect(askRecurringScope).toHaveBeenCalledWith(["following", "all"]);
  });

  it("uses the given recurringScope without asking", async () => {
    const { changes, client, askRecurringScope } = await setUp();

    await changes.editEvent(
      refOf(occurrence),
      { summary: "Sync" },
      { recurringScope: "all" },
    );

    expect(askRecurringScope).not.toHaveBeenCalled();
    expect(client.writes()).toHaveLength(1);
  });

  it("keeps showing the edit while the recurring scope prompt is open", async () => {
    const prompt = deferred<RecurringScope | undefined>();
    const { changes } = await setUp({ recurringScope: prompt.promise });

    const saving = changes.editEvent(refOf(occurrence), {
      start: at(16, 9),
      end: at(16, 9, 30),
    });
    flush();

    expect(shown(changes, occurrence)?.start).toEqual(at(16, 9));
    prompt.resolve("this");
    await saving;
  });

  it("saves when events reload while the recurring scope prompt is open", async () => {
    const prompt = deferred<RecurringScope | undefined>();
    const { changes, client } = await setUp({ recurringScope: prompt.promise });

    const saving = changes.editEvent(refOf(occurrence), { summary: "Sync" });
    await changes.reloadEvents();
    flush();
    expect(shown(changes, occurrence)?.summary).toBe("Sync");
    prompt.resolve("this");

    expect(await saving).toBe("saved");
    flush();
    expect(client.writes()).toHaveLength(1);
    expect(shown(changes, occurrence)?.summary).toBe("Sync");
  });

  it("puts the event back when the recurring scope prompt is cancelled", async () => {
    const { changes, client } = await setUp({
      recurringScope: Promise.resolve(undefined),
    });

    const outcome = await changes.editEvent(refOf(occurrence), {
      summary: "Sync",
    });
    flush();

    expect(outcome).toBe("cancelled");
    expect(client.writes()).toEqual([]);
    expect(shown(changes, occurrence)?.summary).toBe("Standup");
  });

  it("restores the series when the split's new series fails", async () => {
    const { changes, client, reportFailure } = await setUp({
      recurringScope: "following",
    });
    client.failNext("insertEvent");

    const outcome = await changes.editEvent(refOf(occurrence), {
      summary: "Sync",
    });

    expect(outcome).toBe("failed");
    expect(client.writes().at(-1)).toEqual({
      method: "patchEvent",
      eventId: "s1",
      patch: {
        recurrence: series.recurrence,
        start: series.start,
        end: series.end,
      },
    });
    expect(client.stored("s1")?.recurrence).toEqual(series.recurrence);
    expect(reportFailure).toHaveBeenCalled();
  });

  it("counts occurrences before the split for a series ending after a count", async () => {
    const { changes, client } = await setUp({
      recurringScope: "following",
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=5"],
    });
    client.occurrencesBefore = 2;

    await changes.editEvent(refOf(occurrence), { summary: "Sync" });

    expect(client.writes().at(-1)).toMatchObject({
      method: "insertEvent",
      fields: { recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=3"] },
    });
  });

  it("runs edits of one event one after another", async () => {
    const { changes, client } = await setUp();

    const first = changes.editEvent(refOf(single), { summary: "One" });
    const second = changes.editEvent(refOf(single), { summary: "Two" });
    flush();
    expect(shown(changes, single)?.summary).toBe("Two");

    expect(await Promise.all([first, second])).toEqual(["saved", "saved"]);
    flush();
    expect(
      client.writes().map((call) => "patch" in call && call.patch),
    ).toEqual([{ summary: "One" }, { summary: "Two" }]);
    expect(shown(changes, single)?.summary).toBe("Two");
  });

  it("fetches a series once and again after a change to it", async () => {
    const { changes, client } = await setUp();
    const seriesFetches = () =>
      client.calls.filter(({ method }) => method === "getEvent").length;

    expect(changes.seriesOf(refOf(occurrence))).toBeUndefined();
    await settle();
    expect(changes.seriesOf(refOf(occurrence))?.summary).toBe("Standup");
    expect(changes.seriesOf(refOf(firstOccurrence))?.summary).toBe("Standup");
    expect(seriesFetches()).toBe(1);

    await changes.editEvent(
      refOf(occurrence),
      { summary: "Sync" },
      { recurringScope: "all" },
    );
    changes.seriesOf(refOf(occurrence));
    await settle();

    expect(changes.seriesOf(refOf(occurrence))?.summary).toBe("Sync");
  });

  it.each([
    [
      "this",
      [{ method: "deleteEvent", eventId: "s1_20261215", notifyGuests: true }],
    ],
    ["all", [{ method: "deleteEvent", eventId: "s1", notifyGuests: true }]],
    [
      "following",
      [{ method: "patchEvent", eventId: "s1", patch: { recurrence: ENDED } }],
    ],
  ] as const)(
    "deletes with recurringScope %s",
    async (recurringScope, writes) => {
      const { changes, client } = await setUp();

      const outcome = await changes.deleteEvent(refOf(occurrence), {
        recurringScope,
        notifyGuests: true,
      });
      flush();

      expect(outcome).toBe("saved");
      expect(client.writes()).toMatchObject(writes);
      if (recurringScope !== "following")
        expect(shown(changes, occurrence)).toBeUndefined();
    },
  );

  it("reports a failed delete and keeps the event", async () => {
    const { changes, client, reportFailure } = await setUp();
    client.failNext("deleteEvent");

    const outcome = await changes.deleteEvent(refOf(single), {
      recurringScope: "this",
      notifyGuests: false,
    });
    flush();

    expect(outcome).toBe("failed");
    expect(shown(changes, single)).toBeDefined();
    expect(reportFailure).toHaveBeenCalledWith(expect.any(Error), {
      action: "deleting the event",
    });
  });

  it("creates an event and shows it", async () => {
    const { changes } = await setUp();

    const ref = await changes.createEvent(
      { accountEmail: ACCOUNT_EMAIL, calendar },
      {
        summary: "Review",
        description: "",
        location: "",
        start: at(5, 9),
        end: at(5, 10),
      },
    );
    flush();

    expect(ref).toEqual({
      accountEmail: ACCOUNT_EMAIL,
      calendarId: "c1",
      eventId: "new-1",
    });
    expect(changes.events().at(-1)?.event.summary).toBe("Review");
  });
});
