import { createEffect, createMemo, createSignal, For } from "solid-js";
import {
  addMonths,
  dayKey,
  isSameDay,
  isSameMonth,
  monthGridDays,
  visibleDays,
  weekdayOrder,
} from "../calendar-dates.ts";
import { allDayEventsOnDay, timedEventsOnDay } from "../calendar-events.ts";
import { calendarFormat, minWeekdayNames } from "../calendar-format.ts";
import { useCalendar } from "../calendar-context.ts";
import { IconButton } from "../ui.tsx";

/**
 * A small month to jump around. It browses months on its own; picking a day
 * moves the main calendar there. The days the main calendar shows are
 * highlighted, and days with events or open tasks get a dot.
 */
export function MiniMonth() {
  const calendar = useCalendar();
  /** Any day in a month the user paged to; otherwise the selected month. */
  const [pagedMonth, setPagedMonth] = createSignal<Date | undefined>();
  // Follow the main calendar again whenever its day changes.
  createEffect(
    () => calendar.selectedDate,
    () => setPagedMonth(undefined),
  );
  const month = () => pagedMonth() ?? calendar.selectedDate;

  const dayKeysInView = createMemo(() =>
    calendar.state.mode === "month"
      ? new Set<string>()
      : new Set(
          visibleDays({
            mode: calendar.state.mode,
            date: calendar.selectedDate,
            firstDayOfWeek: calendar.firstDayOfWeek,
          }).map(dayKey),
        ),
  );
  const hasItems = (day: Date) =>
    (calendar.visibleTasksByDay.get(dayKey(day)) ?? []).some(
      (task) => !task.completed,
    ) ||
    allDayEventsOnDay(calendar.visibleEvents, day).length > 0 ||
    timedEventsOnDay(calendar.visibleEvents, day).length > 0;

  return (
    <div class="oogle-mini-month">
      <div class="oogle-mini-month-header">
        <span class="oogle-mini-month-title">
          {calendarFormat.monthYear(month())}
        </span>
        <IconButton
          icon="chevron-up"
          label="Previous month"
          onClick={() => setPagedMonth(addMonths(month(), -1))}
        />
        <IconButton
          icon="chevron-down"
          label="Next month"
          onClick={() => setPagedMonth(addMonths(month(), 1))}
        />
      </div>
      <div class={["oogle-mini-month-grid", `is-${calendar.state.mode}-mode`]}>
        <For each={weekdayOrder(calendar.firstDayOfWeek)}>
          {(weekday) => (
            <span class="oogle-mini-month-weekday">
              {minWeekdayNames()[weekday] ?? ""}
            </span>
          )}
        </For>
        <For each={monthGridDays(month(), calendar.firstDayOfWeek)}>
          {(day) => (
            <button
              type="button"
              class={[
                "oogle-mini-month-day",
                {
                  "is-other-month": !isSameMonth(day, month()),
                  "is-today": isSameDay(day, calendar.today),
                  "is-selected": isSameDay(day, calendar.selectedDate),
                  "is-in-view": dayKeysInView().has(dayKey(day)),
                  "has-items": hasItems(day),
                },
              ]}
              aria-label={calendarFormat.longDate(day)}
              onClick={() => calendar.actions.selectDate(day)}
            >
              {day.getDate()}
            </button>
          )}
        </For>
      </div>
    </div>
  );
}
