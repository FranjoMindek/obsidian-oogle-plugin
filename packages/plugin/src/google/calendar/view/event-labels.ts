import { DRAFT_EVENT_KEY, type ViewEvent } from "./calendar-events.ts";
import { calendarFormat } from "./calendar-format.ts";

/** Events the user can drag and edit: their calendar allows it, or a draft. */
export function isEditable(viewEvent: ViewEvent): boolean {
  return viewEvent.key === DRAFT_EVENT_KEY || viewEvent.calendar.canEditEvents;
}

export function eventTitle(viewEvent: ViewEvent): string {
  if (viewEvent.key === DRAFT_EVENT_KEY && !viewEvent.event.summary) {
    return "New event";
  }
  // Free/busy calendars only say when someone is busy.
  if (viewEvent.calendar.showsOnlyFreeBusy && !viewEvent.event.summary) {
    return "Busy";
  }
  return viewEvent.event.summary || "(No title)";
}

/** `9:15 – 9:30 AM`, as the locale writes times. */
export function timeRange({ event: { start, end } }: ViewEvent): string {
  if (start.kind !== "timed" || end.kind !== "timed") return "";
  return `${calendarFormat.time(start.instant)} – ${calendarFormat.time(end.instant)}`;
}
