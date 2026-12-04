import type { GoogleCalendarEventTime } from "../google-calendar-client.ts";
import {
  addDays,
  dateFromDayKey,
  dayKey,
  type WeekdayIndex,
} from "./calendar-dates.ts";

/**
 * Repeat rules as Google Calendar offers them, read from and written to an
 * event's `recurrence` (RFC 5545 `RRULE` lines). Rules beyond that, like
 * "the last weekday of the month", are left as they are.
 */
export interface RepeatRule {
  frequency: RepeatFrequency;
  /** Every `interval` days, weeks, months or years. */
  interval: number;
  /** Weekly: the days, Sunday is 0. Empty means the start's day. */
  weekdays: WeekdayIndex[];
  /** Monthly: on the start's day of the month, or e.g. its first Tuesday. */
  monthlyOn: "day-of-month" | "weekday";
  end: RepeatEnd;
}

export type RepeatFrequency = "daily" | "weekly" | "monthly" | "yearly";

export type RepeatEnd =
  | { kind: "never" }
  /** The last day it can repeat on, `YYYY-MM-DD`. */
  | { kind: "on"; day: string }
  | { kind: "after"; count: number };

/** What an event's `recurrence` amounts to. */
export type EventRepeat =
  | { kind: "none" }
  | { kind: "rule"; rule: RepeatRule }
  /** Repeats in a way Oogle can't edit; it can only be replaced. */
  | { kind: "other" };

export function eventRepeatOf(recurrence: readonly string[]): EventRepeat {
  const ruleLines = recurrence.filter((line) => line.startsWith("RRULE:"));
  if (ruleLines.length === 0) {
    return recurrence.length === 0 ? { kind: "none" } : { kind: "other" };
  }
  const [ruleLine] = ruleLines;
  const rule = ruleLines.length === 1 && ruleLine && readRule(ruleLine);
  return rule ? { kind: "rule", rule } : { kind: "other" };
}

/**
 * The event's `recurrence` with its rule replaced, keeping exceptions like
 * `EXDATE`. No rule means it stops repeating.
 */
export function recurrenceWithRule({
  recurrence,
  rule,
  start,
}: {
  recurrence: readonly string[];
  rule: RepeatRule | undefined;
  start: GoogleCalendarEventTime;
}): string[] {
  if (!rule) return [];
  return [
    ruleLineOf(rule, start),
    ...recurrence.filter((line) => !line.startsWith("RRULE:")),
  ];
}

/** The rule line Google stores, e.g. `RRULE:FREQ=WEEKLY;BYDAY=TU`. */
export function ruleLineOf(
  rule: RepeatRule,
  start: GoogleCalendarEventTime,
): string {
  const startDate = dateOfTime(start);
  const parts = [`FREQ=${rule.frequency.toUpperCase()}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.frequency === "weekly") {
    const weekdays =
      rule.weekdays.length > 0
        ? sortedMondayFirst(rule.weekdays)
        : [startDate.getDay() as WeekdayIndex];
    parts.push(`BYDAY=${weekdays.map((day) => WEEKDAY_CODES[day]).join(",")}`);
  }
  if (rule.frequency === "monthly" && rule.monthlyOn === "weekday") {
    parts.push(
      `BYDAY=${weekdayOrdinal(startDate)}${WEEKDAY_CODES[startDate.getDay() as WeekdayIndex]}`,
    );
  }
  if (rule.end.kind === "on") {
    parts.push(`UNTIL=${untilValue(rule.end.day, start.kind === "all-day")}`);
  }
  if (rule.end.kind === "after") parts.push(`COUNT=${rule.end.count}`);
  return `RRULE:${parts.join(";")}`;
}

/** A choice in the repeat picker. */
export interface RepeatPreset {
  label: string;
  rule: RepeatRule;
}

/** Google Calendar's quick choices for an event starting on `start`. */
export function repeatPresets(start: Date): RepeatPreset[] {
  const weekday = start.getDay() as WeekdayIndex;
  const rule = (changes: Partial<RepeatRule>): RepeatRule => ({
    frequency: "daily",
    interval: 1,
    weekdays: [],
    monthlyOn: "day-of-month",
    end: { kind: "never" },
    ...changes,
  });
  return [
    { label: "Daily", rule: rule({}) },
    {
      label: `Weekly on ${longWeekday(weekday)}`,
      rule: rule({ frequency: "weekly", weekdays: [weekday] }),
    },
    {
      label: `Monthly on the ${ordinalName(weekdayOrdinal(start))} ${longWeekday(weekday)}`,
      rule: rule({ frequency: "monthly", monthlyOn: "weekday" }),
    },
    {
      label: `Annually on ${monthDay(start)}`,
      rule: rule({ frequency: "yearly" }),
    },
    {
      label: "Every weekday (Monday to Friday)",
      rule: rule({ frequency: "weekly", weekdays: [1, 2, 3, 4, 5] }),
    },
  ];
}

/** Whether two rules repeat the same way for an event starting on `start`. */
export function isSameRule(
  a: RepeatRule,
  b: RepeatRule,
  start: GoogleCalendarEventTime,
): boolean {
  return ruleLineOf(a, start) === ruleLineOf(b, start);
}

/** `Weekly on Tuesday`, `Every 2 weeks on Mon, Wed, until Mar 2, 2027`. */
export function describeRepeatRule(
  rule: RepeatRule,
  start: GoogleCalendarEventTime,
): string {
  const startDate = dateOfTime(start);
  const preset = repeatPresets(startDate).find((candidate) =>
    isSameRule(candidate.rule, rule, start),
  );
  return preset
    ? preset.label
    : `${repeatsEvery(rule, startDate)}${endText(rule.end)}`;
}

/**
 * The rule after its event moved by `dayShift` days: weekly days move along,
 * so a Monday and Wednesday event moved a day repeats Tuesday and Thursday.
 * Monthly and yearly rules follow the start by themselves.
 */
export function shiftRuleDays(rule: RepeatRule, dayShift: number): RepeatRule {
  if (rule.frequency !== "weekly" || dayShift % 7 === 0) return rule;
  return {
    ...rule,
    weekdays: rule.weekdays.map(
      (day) => ((((day + dayShift) % 7) + 7) % 7) as WeekdayIndex,
    ),
  };
}

/** The local day an event time falls on. */
export function dateOfTime(time: GoogleCalendarEventTime): Date {
  if (time.kind === "timed") {
    const { instant } = time;
    return new Date(
      instant.getFullYear(),
      instant.getMonth(),
      instant.getDate(),
    );
  }
  return dateFromDayKey(time.day) ?? new Date(Number.NaN);
}

/** `1` for the first Tuesday of a month, `-1` for a fifth, which is the last. */
export function weekdayOrdinal(date: Date): number {
  const ordinal = Math.ceil(date.getDate() / 7);
  return ordinal === 5 ? -1 : ordinal;
}

/** An `UNTIL` value as Google writes it, for the end of `day`. */
export function untilValue(day: string, allDay: boolean): string {
  if (allDay) return day.replaceAll("-", "");
  const nextDay = dateFromDayKey(day);
  if (!nextDay) return day.replaceAll("-", "");
  // The last second of the local day, in UTC.
  const endOfDay = new Date(addDays(nextDay, 1).getTime() - 1000);
  return endOfDay.toISOString().replace(/[-:]|\.\d{3}/g, "");
}

function readRule(line: string): RepeatRule | undefined {
  const parts = new Map<string, string>();
  for (const part of line.slice("RRULE:".length).split(";")) {
    const [name, value] = part.split("=");
    if (!name || value === undefined) return undefined;
    parts.set(name.toUpperCase(), value.toUpperCase());
  }
  if ([...parts.keys()].some((name) => !KNOWN_RULE_PARTS.has(name))) {
    return undefined;
  }
  const frequency = FREQUENCIES.find(
    (candidate) => candidate.toUpperCase() === parts.get("FREQ"),
  );
  if (!frequency) return undefined;
  const interval = Number(parts.get("INTERVAL") ?? "1");
  if (!Number.isInteger(interval) || interval < 1) return undefined;
  const end = readEnd(parts);
  if (!end) return undefined;

  const byDay = parts.get("BYDAY")?.split(",") ?? [];
  const byMonthDay = parts.get("BYMONTHDAY");
  const rule: RepeatRule = {
    frequency,
    interval,
    weekdays: [],
    monthlyOn: "day-of-month",
    end,
  };
  if (frequency === "weekly" && !byMonthDay) {
    const weekdays = byDay.map((code) => WEEKDAY_CODES.indexOf(code));
    if (weekdays.some((day) => day === -1)) return undefined;
    return { ...rule, weekdays: weekdays as WeekdayIndex[] };
  }
  if (frequency === "monthly") {
    if (byDay.length === 0) {
      return byMonthDay === undefined || /^\d+$/.test(byMonthDay)
        ? rule
        : undefined;
    }
    const [code] = byDay;
    return byDay.length === 1 &&
      !byMonthDay &&
      code &&
      /^-?\d[A-Z]{2}$/.test(code)
      ? { ...rule, monthlyOn: "weekday" }
      : undefined;
  }
  return byDay.length === 0 && !byMonthDay ? rule : undefined;
}

function readEnd(parts: Map<string, string>): RepeatEnd | undefined {
  const count = parts.get("COUNT");
  const until = parts.get("UNTIL");
  if (count !== undefined && until !== undefined) return undefined;
  if (count !== undefined) {
    const value = Number(count);
    return Number.isInteger(value) && value > 0
      ? { kind: "after", count: value }
      : undefined;
  }
  if (until === undefined) return { kind: "never" };
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(
    until,
  );
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second, utc] = match;
  if (hour === undefined || !utc) {
    return { kind: "on", day: `${year}-${month}-${day}` };
  }
  const instant = new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
    ),
  );
  return { kind: "on", day: dayKey(instant) };
}

function repeatsEvery(rule: RepeatRule, start: Date): string {
  const every = (unit: string, single: string) =>
    rule.interval === 1 ? single : `Every ${rule.interval} ${unit}s`;
  switch (rule.frequency) {
    case "daily":
      return every("day", "Daily");
    case "weekly": {
      const weekdays =
        rule.weekdays.length > 0
          ? sortedMondayFirst(rule.weekdays)
          : [start.getDay() as WeekdayIndex];
      const names =
        weekdays.length === 1
          ? longWeekday(weekdays[0] ?? 0)
          : weekdays.map(shortWeekday).join(", ");
      return `${every("week", "Weekly")} on ${names}`;
    }
    case "monthly":
      return `${every("month", "Monthly")} on ${
        rule.monthlyOn === "weekday"
          ? `the ${ordinalName(weekdayOrdinal(start))} ${longWeekday(start.getDay() as WeekdayIndex)}`
          : `day ${start.getDate()}`
      }`;
    case "yearly":
      return `${every("year", "Annually")} on ${monthDay(start)}`;
  }
}

function endText(end: RepeatEnd): string {
  if (end.kind === "after") {
    return end.count === 1 ? ", once" : `, ${end.count} times`;
  }
  if (end.kind === "on") {
    const day = dateFromDayKey(end.day);
    return day ? `, until ${mediumDate(day)}` : "";
  }
  return "";
}

function sortedMondayFirst(weekdays: readonly WeekdayIndex[]): WeekdayIndex[] {
  return [...new Set(weekdays)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
}

function ordinalName(ordinal: number): string {
  return ORDINAL_NAMES[ordinal] ?? "last";
}

// The picker's sentences are English, so their dates are too.
function longWeekday(weekday: WeekdayIndex): string {
  return formatEnglish(new Date(2023, 0, 1 + weekday), { weekday: "long" });
}

function shortWeekday(weekday: WeekdayIndex): string {
  return formatEnglish(new Date(2023, 0, 1 + weekday), { weekday: "short" });
}

function monthDay(date: Date): string {
  return formatEnglish(date, { month: "long", day: "numeric" });
}

function mediumDate(date: Date): string {
  return formatEnglish(date, { dateStyle: "medium" });
}

function formatEnglish(
  date: Date,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat("en-US", options).format(date);
}

const FREQUENCIES: readonly RepeatFrequency[] = [
  "daily",
  "weekly",
  "monthly",
  "yearly",
];

/** By weekday index, Sunday first. */
const WEEKDAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

const KNOWN_RULE_PARTS = new Set([
  "FREQ",
  "INTERVAL",
  "COUNT",
  "UNTIL",
  "BYDAY",
  "BYMONTHDAY",
  "WKST",
]);

const ORDINAL_NAMES: Record<number, string> = {
  1: "first",
  2: "second",
  3: "third",
  4: "fourth",
  [-1]: "last",
};
