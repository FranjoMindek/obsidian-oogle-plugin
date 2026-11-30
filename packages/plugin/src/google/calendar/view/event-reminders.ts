import type {
  GoogleCalendar,
  GoogleCalendarEvent,
  GoogleEventReminder,
  GoogleEventReminders,
} from "../google-calendar-client.ts";

/** Minutes offered when adding a reminder. */
export const REMINDER_CHOICES = [0, 5, 10, 15, 30, 60, 120, 1440, 10080];

/** Google allows at most this many reminders on an event. */
export const MAX_REMINDERS = 5;

/** The reminders that apply: the event's own, or the calendar's defaults. */
export function effectiveReminders(
  event: GoogleCalendarEvent,
  calendar: GoogleCalendar,
): GoogleEventReminder[] {
  return event.reminders.useDefault
    ? calendar.defaultReminders
    : event.reminders.overrides;
}

/** Adds a notification reminder; the defaults become the event's own first. */
export function withAddedReminder(
  event: GoogleCalendarEvent,
  calendar: GoogleCalendar,
  minutes: number,
): GoogleEventReminders | undefined {
  const current = effectiveReminders(event, calendar);
  if (current.length >= MAX_REMINDERS) return undefined;
  if (
    current.some(
      (reminder) => reminder.minutes === minutes && reminder.method === "popup",
    )
  ) {
    return undefined;
  }
  return {
    useDefault: false,
    overrides: [...current, { method: "popup" as const, minutes }].sort(
      (a, b) => a.minutes - b.minutes,
    ),
  };
}

export function withoutReminder(
  event: GoogleCalendarEvent,
  calendar: GoogleCalendar,
  removed: GoogleEventReminder,
): GoogleEventReminders {
  return {
    useDefault: false,
    overrides: effectiveReminders(event, calendar).filter(
      (reminder) =>
        reminder.minutes !== removed.minutes ||
        reminder.method !== removed.method,
    ),
  };
}

/** `10 minutes before`, `1 hour before`, `2 days before`, `At start`. */
export function reminderLabel(minutes: number): string {
  if (minutes === 0) return "At start";
  const units: [number, string][] = [
    [10080, "week"],
    [1440, "day"],
    [60, "hour"],
  ];
  for (const [size, unit] of units) {
    if (minutes % size === 0) {
      const count = minutes / size;
      return `${count} ${unit}${count === 1 ? "" : "s"} before`;
    }
  }
  return `${minutes} minute${minutes === 1 ? "" : "s"} before`;
}
