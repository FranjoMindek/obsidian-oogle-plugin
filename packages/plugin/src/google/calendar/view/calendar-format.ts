import { moment } from "obsidian";
import type { WeekdayIndex } from "./calendar-dates.ts";

/** Dates as the calendar shows them, in Obsidian's language. */
export const calendarFormat = {
  monthYear: (date: Date) => format(date, { month: "long", year: "numeric" }),
  shortMonthYear: (date: Date) =>
    format(date, { month: "short", year: "numeric" }),
  shortMonth: (date: Date) => format(date, { month: "short" }),
  /** `November 30, 2026` */
  longDate: (date: Date) => format(date, { dateStyle: "long" }),
  /** `Monday, November 30, 2026` */
  fullDate: (date: Date) => format(date, { dateStyle: "full" }),
  /** `Mon, Nov 30` */
  weekdayMonthDay: (date: Date) =>
    format(date, { weekday: "short", month: "short", day: "numeric" }),
  /** `Nov 1`, for the first of a month in the month grid. */
  monthDay: (date: Date) => format(date, { month: "short", day: "numeric" }),
  shortWeekday: (date: Date) => format(date, { weekday: "short" }),
  /** `8:06 PM` or `20:06`. */
  time: (date: Date) => format(date, { hour: "numeric", minute: "2-digit" }),
  /** `GMT+1`, the offset on that date. */
  timeZone: (date: Date) =>
    new Intl.DateTimeFormat(moment.locale(), { timeZoneName: "shortOffset" })
      .formatToParts(date)
      .find((part) => part.type === "timeZoneName")?.value ?? "",
  /** `1 PM` or `13:00`, as the locale writes hours. */
  hour: (hour: number) =>
    format(new Date(2000, 0, 1, hour), { hour: "numeric" }),
};

/** Short weekday names, index 0 is Sunday. */
export function shortWeekdayNames(): string[] {
  return moment.weekdaysShort();
}

/** Two letter weekday names, index 0 is Sunday. */
export function minWeekdayNames(): string[] {
  return moment.weekdaysMin();
}

/** The locale's first day of the week, as Obsidian's moment knows it. */
export function localeFirstDayOfWeek(): WeekdayIndex {
  return (moment.localeData().firstDayOfWeek() % 7) as WeekdayIndex;
}

function format(date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(moment.locale(), options).format(date);
}
