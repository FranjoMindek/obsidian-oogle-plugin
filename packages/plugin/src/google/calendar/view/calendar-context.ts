import { createContext, useContext } from "solid-js";
import type { CalendarViewContext } from "./calendar-view-context.ts";

/** The calendar view's state and actions, for every component in it. */
export const CalendarContext = createContext<CalendarViewContext>();

/** Throws when rendered outside a `CalendarContext`. */
export function useCalendar(): CalendarViewContext {
  return useContext(CalendarContext);
}
