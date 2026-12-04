import type { GoogleAccountManager } from "../../accounts/google-account-manager.ts";
import type { GoogleAccount } from "../../accounts/google-account.ts";
import {
  type GoogleCalendar,
  GoogleCalendarClient,
  type GoogleCalendarEvent,
  type GoogleCalendarEventPatch,
  type NewGoogleCalendarEvent,
} from "../google-calendar-client.ts";
import {
  endsAfterCount,
  isFirstOccurrence,
  occurrenceSplitInstant,
  recurrenceEndingBefore,
  seriesPatch,
  splitSeries,
} from "./recurring-event-changes.ts";
import { reportFailure } from "../../../obsidian/report-failure.ts";

/** An event as loaded, before the view gives it a color. */
export interface LoadedEvent {
  event: GoogleCalendarEvent;
  accountEmail: string;
  calendar: GoogleCalendar;
}

/** A calendar the view shows, with the account to load it with. */
export interface VisibleCalendar {
  account: GoogleAccount;
  calendar: GoogleCalendar;
}

/**
 * Events of the days in view, from the visible calendars. Loading the same
 * range and calendars again does nothing unless forced; answers to older
 * loads are dropped.
 */
export class CalendarEventsStore {
  private readonly googleAccountManager: GoogleAccountManager;
  private readonly onChange: () => void;
  private loadedEvents: LoadedEvent[] = [];
  private loadedKey: string | undefined;
  private loadGeneration = 0;
  private lastLoad: Parameters<CalendarEventsStore["load"]>[0] | undefined;
  /** Series of shown occurrences, by `seriesCacheKey`. */
  private seriesCache = new Map<
    string,
    Promise<GoogleCalendarEvent | undefined>
  >();

  constructor({
    googleAccountManager,
    onChange,
  }: {
    googleAccountManager: GoogleAccountManager;
    /** Called after events loaded or changed. */
    onChange: () => void;
  }) {
    this.googleAccountManager = googleAccountManager;
    this.onChange = onChange;
  }

  get events(): readonly LoadedEvent[] {
    return this.loadedEvents;
  }

  public async load({
    calendars,
    timeMin,
    timeMax,
    force = false,
  }: {
    calendars: readonly VisibleCalendar[];
    timeMin: Date;
    timeMax: Date;
    force?: boolean;
  }): Promise<void> {
    const key = [
      timeMin.toISOString(),
      timeMax.toISOString(),
      ...calendars.map(
        ({ account, calendar }) => `${account.id}/${calendar.id}`,
      ),
    ].join("|");
    this.lastLoad = { calendars, timeMin, timeMax };
    if (key === this.loadedKey && !force) return;
    if (force) this.seriesCache.clear();
    this.loadedKey = key;
    const generation = ++this.loadGeneration;

    const eventsByCalendar = await Promise.all(
      calendars.map(async ({ account, calendar }) => {
        try {
          const events = await this.client(account).listEvents({
            calendarId: calendar.id,
            timeMin,
            timeMax,
          });
          return events.map((event) => ({
            event,
            accountEmail: account.email,
            calendar,
          }));
        } catch (error) {
          reportFailure(error, {
            action: `loading events of ${calendar.summary}`,
          });
          return [];
        }
      }),
    );
    if (generation !== this.loadGeneration) return;
    this.loadedEvents = eventsByCalendar.flat();
    this.onChange();
  }

  /** Creates an event in Google and shows it. */
  public async insertEvent({
    calendar,
    fields,
  }: {
    calendar: VisibleCalendar;
    fields: NewGoogleCalendarEvent;
  }): Promise<LoadedEvent> {
    const event = await this.client(calendar.account).insertEvent({
      calendarId: calendar.calendar.id,
      fields,
    });
    const loadedEvent = {
      event,
      accountEmail: calendar.account.email,
      calendar: calendar.calendar,
    };
    this.loadedEvents = [...this.loadedEvents, loadedEvent];
    this.onChange();
    return loadedEvent;
  }

  /** Deletes an event in Google and stops showing it. */
  public async deleteEvent({
    loadedEvent,
    account,
    notifyGuests,
  }: {
    loadedEvent: LoadedEvent;
    account: GoogleAccount;
    notifyGuests: boolean;
  }): Promise<void> {
    await this.client(account).deleteEvent({
      calendarId: loadedEvent.calendar.id,
      eventId: loadedEvent.event.id,
      notifyGuests,
    });
    this.loadedEvents = this.loadedEvents.filter(
      (existing) => existing !== loadedEvent,
    );
    this.onChange();
  }

  /** Saves an edit in Google and shows what Google stored. */
  public async patchEvent({
    loadedEvent,
    account,
    patch,
  }: {
    loadedEvent: LoadedEvent;
    account: GoogleAccount;
    patch: GoogleCalendarEventPatch;
  }): Promise<void> {
    const updated = await this.client(account).patchEvent({
      calendarId: loadedEvent.calendar.id,
      eventId: loadedEvent.event.id,
      patch,
    });
    this.loadedEvents = this.loadedEvents.map((existing) =>
      existing === loadedEvent ? { ...existing, event: updated } : existing,
    );
    this.onChange();
  }

  /** The series an occurrence belongs to, fetched once. */
  public getSeries({
    loadedEvent,
    account,
  }: {
    loadedEvent: LoadedEvent;
    account: GoogleAccount;
  }): Promise<GoogleCalendarEvent | undefined> {
    const seriesId = loadedEvent.event.recurringEventId;
    if (!seriesId) return Promise.resolve(undefined);
    const key = seriesCacheKey(loadedEvent);
    let series = this.seriesCache.get(key);
    if (!series) {
      series = this.client(account).getEvent({
        calendarId: loadedEvent.calendar.id,
        eventId: seriesId,
      });
      void series.catch(() => this.seriesCache.delete(key));
      this.seriesCache.set(key, series);
    }
    return series;
  }

  /**
   * Edits an occurrence and the ones after it, or its whole series. Editing
   * the ones after splits the series: it ends the day before, and a new
   * series with the edit starts at the occurrence.
   */
  public async patchSeries({
    loadedEvent,
    account,
    patch,
    scope,
  }: {
    loadedEvent: LoadedEvent;
    account: GoogleAccount;
    patch: GoogleCalendarEventPatch;
    scope: "following" | "all";
  }): Promise<void> {
    const series = await this.requireSeries(loadedEvent, account);
    const client = this.client(account);
    const calendarId = loadedEvent.calendar.id;
    const occurrence = loadedEvent.event;
    if (scope === "all" || isFirstOccurrence(occurrence, series)) {
      await client.patchEvent({
        calendarId,
        eventId: series.id,
        patch: seriesPatch({ patch, occurrence, series }),
      });
    } else {
      const occurrencesBefore = endsAfterCount(series)
        ? await client.countOccurrencesBefore({
            calendarId,
            seriesId: series.id,
            before: occurrenceSplitInstant(occurrence),
          })
        : 0;
      const split = splitSeries({
        patch,
        occurrence,
        series,
        occurrencesBefore,
      });
      await client.patchEvent({
        calendarId,
        eventId: series.id,
        patch: {
          recurrence: split.endedRecurrence,
          start: series.start,
          end: series.end,
        },
      });
      await client.insertEvent({ calendarId, fields: split.following });
    }
    await this.reload();
  }

  /** Deletes an occurrence and the ones after it, or its whole series. */
  public async deleteSeries({
    loadedEvent,
    account,
    scope,
    notifyGuests,
  }: {
    loadedEvent: LoadedEvent;
    account: GoogleAccount;
    scope: "following" | "all";
    notifyGuests: boolean;
  }): Promise<void> {
    const series = await this.requireSeries(loadedEvent, account);
    const client = this.client(account);
    const calendarId = loadedEvent.calendar.id;
    if (scope === "all" || isFirstOccurrence(loadedEvent.event, series)) {
      await client.deleteEvent({
        calendarId,
        eventId: series.id,
        notifyGuests,
      });
    } else {
      await client.patchEvent({
        calendarId,
        eventId: series.id,
        patch: {
          recurrence: recurrenceEndingBefore(series, loadedEvent.event),
          start: series.start,
          end: series.end,
        },
      });
    }
    await this.reload();
  }

  /** Loads the last range again, e.g. after a series changed. */
  public async reload(): Promise<void> {
    if (this.lastLoad) await this.load({ ...this.lastLoad, force: true });
  }

  private async requireSeries(
    loadedEvent: LoadedEvent,
    account: GoogleAccount,
  ): Promise<GoogleCalendarEvent> {
    // Fresh: the cached series may be out of date.
    this.seriesCache.delete(seriesCacheKey(loadedEvent));
    const series = await this.getSeries({ loadedEvent, account });
    if (!series) throw new Error("The event's series is gone");
    return series;
  }

  private client(account: GoogleAccount): GoogleCalendarClient {
    return new GoogleCalendarClient({
      getValidAccessToken: () =>
        this.googleAccountManager.getValidAccessToken(account.id),
    });
  }
}

function seriesCacheKey({
  accountEmail,
  calendar,
  event,
}: LoadedEvent): string {
  return `${accountEmail}/${calendar.id}/${event.recurringEventId ?? ""}`;
}
