import * as v from "valibot";
import {
  arrayOfValid,
  parseWithFallbacks,
  recordOfValid,
} from "../../../shared/valibot.ts";
import { CALENDAR_MODES, type CalendarMode } from "./calendar-dates.ts";

/** Colors as the color picker gives them. */
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export const TASK_TABS = ["today", "all"] as const;
export type TaskTab = (typeof TASK_TABS)[number];

/**
 * How the calendar view looks on this device. Kept in local storage, since
 * a phone and a desktop usually want different views.
 */
export interface CalendarViewState {
  mode: CalendarMode;
  taskTab: TaskTab;
  /** Source keys, see `taskListSourceKey` and `calendarSourceKey`. */
  hiddenSources: string[];
  colorsBySource: Record<string, string>;
  collapsedAccountEmails: string[];
  /** Calendar new events go to, as a `calendarSourceKey`. */
  newEventCalendarKey: string;
  /** Task list new tasks go to, as a `taskListChoiceKey`. */
  newTaskListKey: string;
}

export const DEFAULT_CALENDAR_VIEW_STATE: CalendarViewState = {
  mode: "week",
  taskTab: "today",
  hiddenSources: [],
  colorsBySource: {},
  collapsedAccountEmails: [],
  newEventCalendarKey: "",
  newTaskListKey: "",
};

export function taskListSourceKey(taskListId: string): string {
  return `task-list:${taskListId}`;
}

/** A task list of an account, for picking where new tasks go. */
export function taskListChoiceKey({
  accountEmail,
  taskListId,
}: {
  accountEmail: string;
  taskListId: string;
}): string {
  return `${accountEmail}/${taskListId}`;
}

export function calendarSourceKey({
  accountEmail,
  calendarId,
}: {
  accountEmail: string;
  calendarId: string;
}): string {
  return `calendar:${accountEmail}/${calendarId}`;
}

const CALENDAR_VIEW_STATE_SCHEMA = v.object({
  mode: v.fallback(
    v.picklist(CALENDAR_MODES),
    DEFAULT_CALENDAR_VIEW_STATE.mode,
  ),
  taskTab: v.fallback(
    v.picklist(TASK_TABS),
    DEFAULT_CALENDAR_VIEW_STATE.taskTab,
  ),
  hiddenSources: arrayOfValid(v.string()),
  colorsBySource: recordOfValid(v.pipe(v.string(), v.regex(HEX_COLOR))),
  collapsedAccountEmails: arrayOfValid(v.string()),
  newEventCalendarKey: v.fallback(
    v.string(),
    DEFAULT_CALENDAR_VIEW_STATE.newEventCalendarKey,
  ),
  newTaskListKey: v.fallback(
    v.string(),
    DEFAULT_CALENDAR_VIEW_STATE.newTaskListKey,
  ),
});

/** Stored view state; anything invalid falls back to the defaults. */
export function parseCalendarViewState(stored: unknown): CalendarViewState {
  return parseWithFallbacks(CALENDAR_VIEW_STATE_SCHEMA, stored);
}

/** A stable color per source until the user picks one. */
export function defaultSourceColor(sourceKey: string): string {
  let hash = 0;
  for (let i = 0; i < sourceKey.length; i++) {
    hash = (hash * 31 + sourceKey.charCodeAt(i)) >>> 0;
  }
  return SOURCE_PALETTE[hash % SOURCE_PALETTE.length] ?? "#4285f4";
}

/** Close to Google Calendar's event colors. */
const SOURCE_PALETTE = [
  "#039be5",
  "#33b679",
  "#8e24aa",
  "#e67c73",
  "#f6bf26",
  "#f4511e",
  "#3f51b5",
  "#0b8043",
];
