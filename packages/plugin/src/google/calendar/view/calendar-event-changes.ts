import { createMemo, createSignal } from "solid-js";
import type { GoogleAccountManager } from "../../accounts/google-account-manager.ts";
import {
  type GoogleCalendar,
  GoogleCalendarClient,
  type GoogleCalendarEvent,
  type GoogleCalendarEventPatch,
  type NewGoogleCalendarEvent,
} from "../google-calendar-client.ts";
import {
  type EventChangeRequest,
  type GoogleEventCall,
  needsOccurrenceCount,
  planChanges,
} from "./calendar-event-change-plan.ts";
import { withPatch } from "./calendar-event-edits.ts";
import {
  isOccurrence,
  occurrenceSplitInstant,
  type RecurringScope,
} from "./recurring-event-changes.ts";

export type CalendarEventChanges = ReturnType<
  typeof createCalendarEventChanges
>;

/** Names an event by value, so it survives reloads. */
export interface EventRef {
  accountEmail: string;
  calendarId: string;
  eventId: string;
}

/** An event as loaded, before the view gives it a color. */
export interface LoadedEvent {
  event: GoogleCalendarEvent;
  accountEmail: string;
  calendar: GoogleCalendar;
}

/** A calendar the view shows, with the account it belongs to. */
export interface VisibleCalendar {
  accountEmail: string;
  calendar: GoogleCalendar;
}

export type EventChangeOutcome = "saved" | "cancelled" | "failed";

/** One account's events in Google, see `GoogleCalendarClient`. */
export type CalendarClient = Pick<
  GoogleCalendarClient,
  | "listEvents"
  | "getEvent"
  | "countOccurrencesBefore"
  | "insertEvent"
  | "patchEvent"
  | "deleteEvent"
>;

export interface CalendarEventChangesDeps {
  /** `undefined` once the account can't use Calendar. */
  calendarClientFor: (accountEmail: string) => CalendarClient | undefined;
  /** Asks which occurrences change; `undefined` when cancelled. */
  askRecurringScope: (
    recurringScopes: readonly RecurringScope[],
  ) => Promise<RecurringScope | undefined>;
  reportFailure: (
    error: unknown,
    details: { action: string; notice?: string },
  ) => void;
}

/**
 * The events in view and every change to them in Google. Edits show at once
 * and stay shown while the recurring scope prompt is open and Google saves them; a
 * failed or cancelled edit goes back. Edits of one event run one after
 * another. Create it inside a Solid root.
 */
export function createCalendarEventChanges({
  calendarClientFor,
  askRecurringScope,
  reportFailure,
}: CalendarEventChangesDeps) {
  /** Plain state; `changed` tells Solid when it changed. */
  let loaded: readonly LoadedEvent[] = [];
  let pendingEdits: readonly PendingEdit[] = [];
  const seriesCache = new Map<string, SeriesEntry>();
  const editQueues = new Map<string, Promise<unknown>>();
  let lastLoad: LoadRequest | undefined;
  let loadedKey: string | undefined;
  let loadGeneration = 0;
  /** Series fetched before the last reload are fetched again when read. */
  let seriesEpoch = 0;
  const [changeCount, setChangeCount] = createSignal(0);
  const changed = () => setChangeCount((count) => count + 1);

  const events = createMemo((): readonly LoadedEvent[] => {
    changeCount();
    if (pendingEdits.length === 0) return loaded;
    return loaded.map((loadedEvent) => {
      const key = refKey(eventRefOf(loadedEvent));
      const event = pendingEdits
        .filter((edit) => edit.key === key)
        .reduce(
          (patched, edit) => withPatch(patched, edit.patch),
          loadedEvent.event,
        );
      return event === loadedEvent.event
        ? loadedEvent
        : { ...loadedEvent, event };
    });
  });

  const findLoaded = (ref: EventRef) =>
    loaded.find((loadedEvent) => sameRef(eventRefOf(loadedEvent), ref));

  /** Loads the range; the same range and calendars again does nothing. */
  const loadEvents = (request: LoadRequest) =>
    loadRange(request, { force: false });

  /** Loads the last range again, e.g. for changes made elsewhere. */
  const reloadEvents = async () => {
    if (lastLoad) await loadRange(lastLoad, { force: true });
  };

  const loadRange = async (
    request: LoadRequest,
    { force }: { force: boolean },
  ) => {
    const { calendars, timeMin, timeMax } = request;
    const key = [
      timeMin.toISOString(),
      timeMax.toISOString(),
      ...calendars.map(({ accountEmail, calendar }) =>
        refKey({ accountEmail, calendarId: calendar.id, eventId: "" }),
      ),
    ].join("|");
    lastLoad = request;
    if (key === loadedKey && !force) return;
    if (force) seriesEpoch++;
    loadedKey = key;
    const generation = ++loadGeneration;
    const eventsByCalendar = await Promise.all(
      calendars.map(async ({ accountEmail, calendar }) => {
        try {
          const listed =
            (await calendarClientFor(accountEmail)?.listEvents({
              calendarId: calendar.id,
              timeMin,
              timeMax,
            })) ?? [];
          return listed.map((event) => ({ event, accountEmail, calendar }));
        } catch (error) {
          reportFailure(error, {
            action: `loading events of ${calendar.summary}`,
          });
          return [];
        }
      }),
    );
    if (generation !== loadGeneration) return;
    loaded = eventsByCalendar.flat();
    changed();
  };

  /**
   * The series of a loaded occurrence. Fetched on first read and again after
   * a reload; `undefined` until then.
   */
  const seriesOf = (ref: EventRef): GoogleCalendarEvent | undefined => {
    changeCount();
    const seriesRef = seriesRefOf(ref);
    if (!seriesRef) return undefined;
    const entry = seriesCache.get(refKey(seriesRef));
    if (!entry || (entry.epoch !== seriesEpoch && !entry.fetching)) {
      void fetchSeries(seriesRef).catch((error: unknown) =>
        reportFailure(error, { action: "loading the event's series" }),
      );
    }
    return entry?.value;
  };

  const seriesRefOf = (ref: EventRef): EventRef | undefined => {
    const seriesId = findLoaded(ref)?.event.recurringEventId;
    return seriesId ? { ...ref, eventId: seriesId } : undefined;
  };

  /** Fetches a series and remembers it; no signal changes before it lands. */
  const fetchSeries = async (
    seriesRef: EventRef,
  ): Promise<GoogleCalendarEvent | undefined> => {
    const key = refKey(seriesRef);
    const entry: SeriesEntry = seriesCache.get(key) ?? {
      value: undefined,
      epoch: seriesEpoch,
      fetching: false,
    };
    // Also after a failure: it is tried again after the next reload.
    entry.epoch = seriesEpoch;
    entry.fetching = true;
    seriesCache.set(key, entry);
    try {
      entry.value = await requireCalendarClient(
        seriesRef.accountEmail,
      ).getEvent({
        calendarId: seriesRef.calendarId,
        eventId: seriesRef.eventId,
      });
      changed();
      return entry.value;
    } finally {
      entry.fetching = false;
    }
  };

  const requireCalendarClient = (accountEmail: string) => {
    const client = calendarClientFor(accountEmail);
    if (!client) throw new Error(`${accountEmail} can't use Calendar`);
    return client;
  };

  /**
   * Saves an edit. For an occurrence of a repeating event, asks which ones
   * it applies to, unless `recurringScope` says; a new rule can't apply to just one.
   */
  const editEvent = (
    ref: EventRef,
    patch: GoogleCalendarEventPatch,
    { recurringScope }: { recurringScope?: RecurringScope } = {},
  ): Promise<EventChangeOutcome> => {
    const pendingEdit: PendingEdit = { key: refKey(ref), patch };
    pendingEdits = [...pendingEdits, pendingEdit];
    changed();
    const summary = findLoaded(ref)?.event.summary;
    return queued(ref, async () => {
      try {
        return await change(ref, { kind: "edit", patch }, recurringScope);
      } catch (error) {
        reportFailure(error, {
          action: "saving the event",
          notice: `Couldn't save ${summary || "the event"}.`,
        });
        return "failed";
      } finally {
        pendingEdits = pendingEdits.filter((edit) => edit !== pendingEdit);
        changed();
      }
    });
  };

  /** Deletes an event, or for an occurrence, the ones `recurringScope` says. */
  const deleteEvent = (
    ref: EventRef,
    {
      recurringScope,
      notifyGuests,
    }: { recurringScope: RecurringScope; notifyGuests: boolean },
  ): Promise<EventChangeOutcome> =>
    queued(ref, async () => {
      try {
        return await change(
          ref,
          { kind: "remove", notifyGuests },
          recurringScope,
        );
      } catch (error) {
        reportFailure(error, { action: "deleting the event" });
        return "failed";
      }
    });

  /** Creates an event in Google and shows it; `undefined` if it failed. */
  const createEvent = async (
    { accountEmail, calendar }: VisibleCalendar,
    fields: NewGoogleCalendarEvent,
  ): Promise<EventRef | undefined> => {
    try {
      const event = await requireCalendarClient(accountEmail).insertEvent({
        calendarId: calendar.id,
        fields,
      });
      loaded = [...loaded, { event, accountEmail, calendar }];
      changed();
      return { accountEmail, calendarId: calendar.id, eventId: event.id };
    } catch (error) {
      reportFailure(error, {
        action: "creating the event",
        notice: "Couldn't create the event.",
      });
      return undefined;
    }
  };

  const change = async (
    ref: EventRef,
    request: EventChangeRequest,
    givenRecurringScope: RecurringScope | undefined,
  ): Promise<EventChangeOutcome> => {
    const before = findLoaded(ref)?.event;
    if (!before) throw new Error("The event isn't loaded");
    let recurringScope = givenRecurringScope ?? "this";
    if (!givenRecurringScope && isOccurrence(before)) {
      const chosen = await askRecurringScope(recurringScopesFor(request));
      if (!chosen) return "cancelled";
      recurringScope = chosen;
    }
    // Events may have reloaded while the prompt was open.
    const event = findLoaded(ref)?.event ?? before;
    const client = requireCalendarClient(ref.accountEmail);
    const seriesRef = event.recurringEventId
      ? { ...ref, eventId: event.recurringEventId }
      : undefined;
    // Fresh: the cached series may be out of date.
    const series =
      recurringScope !== "this" && seriesRef
        ? await fetchSeries(seriesRef)
        : undefined;
    const occurrencesBefore = needsOccurrenceCount({
      request,
      recurringScope,
      event,
      series,
    })
      ? await client.countOccurrencesBefore({
          calendarId: ref.calendarId,
          seriesId: event.recurringEventId ?? "",
          before: occurrenceSplitInstant(event),
        })
      : 0;
    const calls = planChanges({
      request,
      recurringScope,
      event,
      series,
      occurrencesBefore,
    });
    const stored = await runCalls(client, ref.calendarId, calls);
    const onlyThisEvent = calls.every(
      (call) => call.kind !== "insert" && call.eventId === event.id,
    );
    if (!onlyThisEvent) {
      await reloadEvents();
    } else if (request.kind === "remove") {
      loaded = loaded.filter(
        (loadedEvent) => !sameRef(eventRefOf(loadedEvent), ref),
      );
    } else if (stored) {
      loaded = loaded.map((loadedEvent) =>
        sameRef(eventRefOf(loadedEvent), ref)
          ? { ...loadedEvent, event: stored }
          : loadedEvent,
      );
    }
    changed();
    return "saved";
  };

  /** Runs one change at a time per event, in the order asked. */
  const queued = <T>(ref: EventRef, task: () => Promise<T>): Promise<T> => {
    const key = refKey(ref);
    const run = (editQueues.get(key) ?? Promise.resolve()).then(task);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    editQueues.set(key, settled);
    void settled.then(() => {
      if (editQueues.get(key) === settled) editQueues.delete(key);
    });
    return run;
  };

  return {
    events,
    seriesOf,
    loadEvents,
    reloadEvents,
    editEvent,
    createEvent,
    deleteEvent,
  };
}

/** The ref of a loaded or view event. */
export function eventRefOf({
  accountEmail,
  calendar,
  event,
}: Pick<LoadedEvent, "accountEmail" | "calendar" | "event">): EventRef {
  return { accountEmail, calendarId: calendar.id, eventId: event.id };
}

/** Scopes to offer: a new rule can't apply to just one occurrence. */
function recurringScopesFor(request: EventChangeRequest): RecurringScope[] {
  return request.kind === "edit" && request.patch.recurrence
    ? ["following", "all"]
    : ["this", "following", "all"];
}

/**
 * Runs the calls in order. When one fails, undoes the ones before it that
 * can be undone, then fails. Returns the last event Google stored.
 */
async function runCalls(
  client: CalendarClient,
  calendarId: string,
  calls: readonly GoogleEventCall[],
): Promise<GoogleCalendarEvent | undefined> {
  const done: GoogleEventCall[] = [];
  let stored: GoogleCalendarEvent | undefined;
  try {
    for (const call of calls) {
      stored = await runCall(client, calendarId, call);
      done.push(call);
    }
    return stored;
  } catch (error) {
    for (const call of done.reverse()) {
      if (call.kind === "patch" && call.undo) {
        await client.patchEvent({
          calendarId,
          eventId: call.eventId,
          patch: call.undo,
        });
      }
    }
    throw error;
  }
}

async function runCall(
  client: CalendarClient,
  calendarId: string,
  call: GoogleEventCall,
): Promise<GoogleCalendarEvent | undefined> {
  switch (call.kind) {
    case "patch":
      return client.patchEvent({
        calendarId,
        eventId: call.eventId,
        patch: call.patch,
      });
    case "insert":
      return client.insertEvent({ calendarId, fields: call.fields });
    case "delete":
      await client.deleteEvent({
        calendarId,
        eventId: call.eventId,
        notifyGuests: call.notifyGuests,
      });
      return undefined;
  }
}

/**
 * Calendar clients of the accounts with Calendar access, one per account.
 * Each client asks for the account's current token on every request.
 */
export function googleCalendarClients(
  googleAccountManager: Pick<GoogleAccountManager, "accountsWithAccessTo">,
): (accountEmail: string) => CalendarClient | undefined {
  const clientsByAccountId = new Map<string, GoogleCalendarClient>();
  return (accountEmail) => {
    const account = googleAccountManager
      .accountsWithAccessTo("calendar")
      .find(({ email }) => email === accountEmail);
    if (!account) return undefined;
    let client = clientsByAccountId.get(account.id);
    if (!client) {
      client = new GoogleCalendarClient(account);
      clientsByAccountId.set(account.id, client);
    }
    return client;
  };
}

interface LoadRequest {
  calendars: readonly VisibleCalendar[];
  timeMin: Date;
  timeMax: Date;
}

interface PendingEdit {
  key: string;
  patch: GoogleCalendarEventPatch;
}

interface SeriesEntry {
  value: GoogleCalendarEvent | undefined;
  /** The `seriesEpoch` it was fetched in. */
  epoch: number;
  fetching: boolean;
}

function refKey({ accountEmail, calendarId, eventId }: EventRef): string {
  return JSON.stringify([accountEmail, calendarId, eventId]);
}

function sameRef(a: EventRef, b: EventRef): boolean {
  return (
    a.accountEmail === b.accountEmail &&
    a.calendarId === b.calendarId &&
    a.eventId === b.eventId
  );
}
