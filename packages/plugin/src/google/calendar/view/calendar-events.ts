import type {
  GoogleCalendar,
  GoogleCalendarEvent,
} from "../google-calendar-client.ts";
import { addDays, dayKey } from "./calendar-dates.ts";

/** An event with what the view needs to show and edit it. */
export interface ViewEvent {
  /** Unique across calendars and accounts. */
  key: string;
  event: GoogleCalendarEvent;
  accountEmail: string;
  calendar: GoogleCalendar;
  color: string;
}

/** The key of the event being created. */
export const DRAFT_EVENT_KEY = "draft";

/** A timed event placed in a day column, in minutes from midnight. */
export interface PlacedTimedEvent {
  viewEvent: ViewEvent;
  startMinute: number;
  endMinute: number;
  /** Overlapping events sit side by side. */
  column: number;
  columnCount: number;
}

export function isAllDay(event: GoogleCalendarEvent): boolean {
  return event.start.kind === "all-day";
}

/** All-day events covering the day, by calendar order of their start. */
export function allDayEventsOnDay(
  events: readonly ViewEvent[],
  day: Date,
): ViewEvent[] {
  const key = dayKey(day);
  return events.filter(({ event: { start, end } }) => {
    if (start.kind !== "all-day" || end.kind !== "all-day") return false;
    return start.day <= key && key < end.day;
  });
}

/** Timed events overlapping the day, by start. */
export function timedEventsOnDay(
  events: readonly ViewEvent[],
  day: Date,
): ViewEvent[] {
  const dayStart = day.getTime();
  const dayEnd = addDays(day, 1).getTime();
  return events
    .filter(({ event: { start, end } }) => {
      if (start.kind !== "timed" || end.kind !== "timed") return false;
      return (
        start.instant.getTime() < dayEnd && end.instant.getTime() > dayStart
      );
    })
    .sort((a, b) => startMs(a) - startMs(b));
}

/**
 * Places a day's timed events: clipped to the day, at least
 * `MIN_EVENT_MINUTES` tall, and overlapping ones in side by side columns.
 */
export function layoutTimedEvents(
  events: readonly ViewEvent[],
  day: Date,
): PlacedTimedEvent[] {
  const dayStart = day.getTime();
  const placed = timedEventsOnDay(events, day)
    .map((viewEvent) => {
      const startMinute = Math.max(
        0,
        minutesSince(dayStart, startMs(viewEvent)),
      );
      const endMinute = Math.min(
        MINUTES_PER_DAY,
        Math.max(
          startMinute + MIN_EVENT_MINUTES,
          minutesSince(dayStart, endMs(viewEvent)),
        ),
      );
      return { viewEvent, startMinute, endMinute, column: 0, columnCount: 1 };
    })
    .sort(
      (a, b) =>
        a.startMinute - b.startMinute ||
        b.endMinute - b.startMinute - (a.endMinute - a.startMinute),
    );

  let cluster: PlacedTimedEvent[] = [];
  let columnEnds: number[] = [];
  let clusterEnd = -1;
  const finishCluster = () => {
    for (const member of cluster) member.columnCount = columnEnds.length;
    cluster = [];
    columnEnds = [];
  };
  for (const item of placed) {
    if (item.startMinute >= clusterEnd) finishCluster();
    const freeColumn = columnEnds.findIndex((end) => end <= item.startMinute);
    item.column = freeColumn === -1 ? columnEnds.length : freeColumn;
    columnEnds[item.column] = item.endMinute;
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.endMinute);
  }
  finishCluster();
  return placed;
}

function startMs({ event }: ViewEvent): number {
  return event.start.kind === "timed" ? event.start.instant.getTime() : 0;
}

function endMs({ event }: ViewEvent): number {
  return event.end.kind === "timed" ? event.end.instant.getTime() : 0;
}

function minutesSince(fromMs: number, toMs: number): number {
  return Math.round((toMs - fromMs) / 60_000);
}

const MINUTES_PER_DAY = 24 * 60;
/** Short events still get room for their title. */
const MIN_EVENT_MINUTES = 20;
