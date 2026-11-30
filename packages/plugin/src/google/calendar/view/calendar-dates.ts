/** Date math for the calendar view. Days are local dates at midnight. */

export const CALENDAR_MODES = ["day", "week", "month"] as const;
export type CalendarMode = (typeof CALENDAR_MODES)[number];

/** 0 is Sunday, as in `Date.getDay`. */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Keeps the day of month where it exists, else the month's last day. */
export function addMonths(date: Date, months: number): Date {
  const firstOfTarget = new Date(
    date.getFullYear(),
    date.getMonth() + months,
    1,
  );
  const lastDay = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth() + 1,
    0,
  ).getDate();
  return new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth(),
    Math.min(date.getDate(), lastDay),
  );
}

export function isSameDay(a: Date, b: Date): boolean {
  return dayKey(a) === dayKey(b);
}

export function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

/** `YYYY-MM-DD`, the format of the `due` property. */
export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `undefined` for anything that isn't `YYYY-MM-DD`. */
export function dateFromDayKey(key: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return undefined;
  const [, year, month, day] = match.map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return undefined;
  }
  return new Date(year, month - 1, day);
}

export function startOfWeek(date: Date, firstDayOfWeek: WeekdayIndex): Date {
  const offset = (date.getDay() - firstDayOfWeek + 7) % 7;
  return addDays(startOfDay(date), -offset);
}

/** Six full weeks around the month, so every month fits the same grid. */
export function monthGridDays(
  dateInMonth: Date,
  firstDayOfWeek: WeekdayIndex,
): Date[] {
  const firstOfMonth = new Date(
    dateInMonth.getFullYear(),
    dateInMonth.getMonth(),
    1,
  );
  const gridStart = startOfWeek(firstOfMonth, firstDayOfWeek);
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
}

/** The days the main calendar shows for a mode. */
export function visibleDays({
  mode,
  date,
  firstDayOfWeek,
}: {
  mode: CalendarMode;
  date: Date;
  firstDayOfWeek: WeekdayIndex;
}): Date[] {
  switch (mode) {
    case "day":
      return [startOfDay(date)];
    case "week": {
      const start = startOfWeek(date, firstDayOfWeek);
      return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    }
    case "month":
      return monthGridDays(date, firstDayOfWeek);
  }
}

/** One step back or forward in the current mode. */
export function shiftDate({
  mode,
  date,
  direction,
}: {
  mode: CalendarMode;
  date: Date;
  direction: -1 | 1;
}): Date {
  switch (mode) {
    case "day":
      return addDays(date, direction);
    case "week":
      return addDays(date, 7 * direction);
    case "month":
      return addMonths(date, direction);
  }
}

/** Weekday indexes in display order. */
export function weekdayOrder(firstDayOfWeek: WeekdayIndex): WeekdayIndex[] {
  return Array.from(
    { length: 7 },
    (_, i) => ((firstDayOfWeek + i) % 7) as WeekdayIndex,
  );
}
