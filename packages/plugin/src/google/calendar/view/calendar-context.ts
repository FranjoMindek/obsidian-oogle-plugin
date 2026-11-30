import { createContext, useContext } from "solid-js";
import type { CalendarViewContext } from "./calendar-view-context.ts";

/** The calendar view's state and actions, for every component in it. */
export const CalendarContext = createContext<CalendarViewContext>();

export function useCalendar(): CalendarViewContext {
  const context = useContext(CalendarContext);
  if (!context) throw new Error("Calendar components need a CalendarContext.");
  return context;
}
