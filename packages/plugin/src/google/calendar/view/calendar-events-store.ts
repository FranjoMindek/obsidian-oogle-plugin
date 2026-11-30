import type { GoogleAccountManager } from "../../accounts/google-account-manager.ts";
import type { GoogleAccount } from "../../accounts/google-account.ts";
import {
  type GoogleCalendar,
  GoogleCalendarClient,
  type GoogleCalendarEvent,
  type GoogleCalendarEventPatch,
  type NewGoogleCalendarEvent,
} from "../google-calendar-client.ts";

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
    if (key === this.loadedKey && !force) return;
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
          console.error(
            `Oogle: loading events of ${calendar.summary} failed`,
            error,
          );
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

  private client(account: GoogleAccount): GoogleCalendarClient {
    return new GoogleCalendarClient({
      getValidAccessToken: () =>
        this.googleAccountManager.getValidAccessToken(account.id),
    });
  }
}
