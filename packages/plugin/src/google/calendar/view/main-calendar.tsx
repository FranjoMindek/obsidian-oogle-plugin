import type { JSX } from "@solidjs/web";
import { createMemo, For, Match, onSettled, Show, Switch } from "solid-js";
import { useCalendar } from "./calendar-context.ts";
import {
  CALENDAR_MODES,
  type CalendarMode,
  dayKey,
  isSameDay,
  isSameMonth,
  visibleDays,
  weekdayOrder,
} from "./calendar-dates.ts";
import { newEventTimes } from "./calendar-event-edits.ts";
import {
  allDayEventsOnDay,
  layoutTimedEvents,
  timedEventsOnDay,
} from "./calendar-events.ts";
import { calendarFormat, shortWeekdayNames } from "./calendar-format.ts";
import { AllDayEventChip, EventRow, TimedEventBlock } from "./event-chips.tsx";
import { enableDayDrag } from "./interactions/day-drag.ts";
import { enableTimeGridPointer } from "./interactions/time-grid-pointer.ts";
import { TaskChip } from "./task-chip.tsx";
import { IconButton } from "./ui.tsx";

/** Items a month cell shows before collapsing the rest into "N more". */
const MONTH_CELL_ITEM_LIMIT = 3;

/**
 * The main calendar: a slim bar with the controls on the right, a large
 * title, then a time grid for day and week, or a month grid.
 */
export function MainCalendar() {
  const calendar = useCalendar();
  return (
    <div class="oogle-calendar-main">
      <Toolbar />
      <div class="oogle-calendar-title">{calendarTitle()}</div>
      <Switch>
        <Match when={calendar.state.mode === "month"}>
          <MonthGrid />
        </Match>
        <Match when={calendar.state.mode !== "month"}>
          <TimeGrid />
        </Match>
      </Switch>
    </div>
  );

  /** The month, or both months when a week spans two. */
  function calendarTitle(): string {
    const { mode } = calendar.state;
    if (mode === "day") return calendarFormat.longDate(calendar.selectedDate);
    if (mode === "month")
      return calendarFormat.monthYear(calendar.selectedDate);
    const days = visibleDays({
      mode,
      date: calendar.selectedDate,
      firstDayOfWeek: calendar.firstDayOfWeek,
    });
    const first = days[0] ?? calendar.selectedDate;
    const last = days.at(-1) ?? calendar.selectedDate;
    if (isSameMonth(first, last)) return calendarFormat.monthYear(first);
    if (first.getFullYear() === last.getFullYear()) {
      return `${calendarFormat.shortMonth(first)} – ${calendarFormat.shortMonthYear(last)}`;
    }
    return `${calendarFormat.shortMonthYear(first)} – ${calendarFormat.shortMonthYear(last)}`;
  }
}

function Toolbar() {
  const calendar = useCalendar();
  return (
    <div class="oogle-calendar-toolbar">
      <Show when={!calendar.sidebarOpen}>
        <IconButton
          icon="panel-left"
          label="Show sidebar"
          onClick={() => calendar.actions.toggleSidebar()}
        />
      </Show>
      <div class="oogle-toolbar-spacer" />
      <IconButton
        icon="plus"
        label="New event"
        onClick={() => calendar.actions.startDraftNow()}
      />
      <select
        class={["dropdown", "oogle-mode-select"]}
        aria-label="Calendar view"
        value={calendar.state.mode}
        onChange={(event) => {
          const mode = CALENDAR_MODES.find(
            (option) => option === event.currentTarget.value,
          );
          if (mode) calendar.actions.setMode(mode);
        }}
      >
        <For each={CALENDAR_MODES}>
          {(mode) => <option value={mode}>{MODE_NAMES[mode]}</option>}
        </For>
      </select>
      <button
        type="button"
        class="oogle-today-button"
        onClick={() => calendar.actions.goToToday()}
      >
        Today
      </button>
      <IconButton
        icon="chevron-left"
        label="Previous"
        onClick={() => calendar.actions.stepDate(-1)}
      />
      <IconButton
        icon="chevron-right"
        label="Next"
        onClick={() => calendar.actions.stepDate(1)}
      />
      <IconButton
        icon="panel-right"
        label={calendar.detailsOpen ? "Hide details" : "Show details"}
        class="oogle-details-toggle"
        onClick={() => calendar.actions.toggleDetails()}
      />
    </div>
  );
}

/** Day or week: headers, an All-day row, then 24 hours that scroll. */
function TimeGrid() {
  const calendar = useCalendar();
  const days = createMemo(() =>
    visibleDays({
      mode: calendar.state.mode,
      date: calendar.selectedDate,
      firstDayOfWeek: calendar.firstDayOfWeek,
    }),
  );
  const todayInView = () =>
    days().some((day) => isSameDay(day, calendar.today));
  const nowStyle = (): JSX.CSSProperties => {
    const minutes = calendar.now.getHours() * 60 + calendar.now.getMinutes();
    return { "--oogle-now-offset": String(minutes / 1440) };
  };

  let scrollEl: HTMLDivElement | undefined;
  let bodyEl: HTMLDivElement | undefined;
  let allDayEl: HTMLDivElement | undefined;
  onSettled(() => {
    // Opens on the working day, like Google Calendar.
    if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight * (8 / 24);
    if (bodyEl) enableTimeGridPointer({ bodyEl, days, context: calendar });
    if (allDayEl) enableDayDrag({ containerEl: allDayEl, context: calendar });
  });

  return (
    <div
      class="oogle-time-grid"
      style={{ "--oogle-day-count": String(days().length) }}
    >
      <div class="oogle-time-grid-header">
        <div class={["oogle-time-gutter", "oogle-time-zone"]}>
          {calendarFormat.timeZone(calendar.today)}
        </div>
        <For each={days()}>
          {(day) => (
            <button
              type="button"
              class={[
                "oogle-day-header",
                {
                  "is-today": isSameDay(day, calendar.today),
                  "is-selected": isSameDay(day, calendar.selectedDate),
                },
              ]}
              aria-label={calendarFormat.longDate(day)}
              onClick={() => calendar.actions.showDay(day)}
            >
              <span class="oogle-day-header-weekday">
                {calendarFormat.shortWeekday(day)}
              </span>
              <span class="oogle-day-header-number">{day.getDate()}</span>
            </button>
          )}
        </For>
      </div>

      <div
        class="oogle-all-day-row"
        ref={(element) => {
          allDayEl = element;
        }}
      >
        <div class="oogle-time-gutter">All-day</div>
        <For each={days()}>
          {(day) => (
            <div
              class="oogle-all-day-cell"
              data-day-key={dayKey(day)}
              // The empty part of the cell starts an all-day event.
              onClick={(event) => {
                if (event.target === event.currentTarget) {
                  calendar.actions.startDraft(
                    newEventTimes({ day, allDay: true }),
                  );
                }
              }}
              onContextMenu={(event) => {
                if (event.target === event.currentTarget) {
                  calendar.actions.openEmptySpaceMenu(event, {
                    day,
                    allDay: true,
                  });
                }
              }}
            >
              <For each={allDayEventsOnDay(calendar.visibleEvents, day)}>
                {(viewEvent) => <AllDayEventChip viewEvent={viewEvent} />}
              </For>
              <For each={calendar.visibleTasksByDay.get(dayKey(day)) ?? []}>
                {(task) => <TaskChip task={task} compact />}
              </For>
            </div>
          )}
        </For>
      </div>

      <div
        class="oogle-time-grid-scroll"
        ref={(element) => {
          scrollEl = element;
        }}
      >
        <div
          class="oogle-time-grid-body"
          ref={(element) => {
            bodyEl = element;
          }}
        >
          <div class="oogle-time-gutter">
            <For each={HOURS}>
              {(hour) => (
                <div class="oogle-hour-label">
                  {hour === 0 ? "" : calendarFormat.hour(hour)}
                </div>
              )}
            </For>
          </div>
          <For each={days()}>
            {(day) => (
              <div
                class={[
                  "oogle-day-column",
                  { "is-today": isSameDay(day, calendar.today) },
                ]}
                onContextMenu={(event) => {
                  const target = event.target as Node | null;
                  if (!target?.instanceOf(Element)) return;
                  if (!target.hasClass("oogle-hour-slot")) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const minute =
                    ((event.clientY - rect.top) / rect.height) * 24 * 60;
                  calendar.actions.openEmptySpaceMenu(event, {
                    day,
                    minute: Math.floor(minute / 30) * 30,
                  });
                }}
              >
                <For each={HOURS}>{() => <div class="oogle-hour-slot" />}</For>
                <For each={layoutTimedEvents(calendar.visibleEvents, day)}>
                  {(placed) => <TimedEventBlock placed={placed} />}
                </For>
                <Show when={isSameDay(day, calendar.today)}>
                  <div class="oogle-now-line" style={nowStyle()} />
                </Show>
              </div>
            )}
          </For>
          {/* Like Notion Calendar: the time in the gutter and a faint line across. */}
          <Show when={todayInView()}>
            <div class="oogle-now-indicator" style={nowStyle()}>
              <span class="oogle-now-label">
                {calendarFormat.time(calendar.now)}
              </span>
            </div>
          </Show>
        </div>
      </div>
    </div>
  );
}

function MonthGrid() {
  const calendar = useCalendar();
  let gridEl: HTMLDivElement | undefined;
  onSettled(() => {
    if (gridEl) enableDayDrag({ containerEl: gridEl, context: calendar });
  });
  return (
    <div
      class="oogle-month-grid"
      ref={(element) => {
        gridEl = element;
      }}
    >
      <For each={weekdayOrder(calendar.firstDayOfWeek)}>
        {(weekday) => (
          <div class="oogle-month-weekday">
            {shortWeekdayNames()[weekday] ?? ""}
          </div>
        )}
      </For>
      <For
        each={visibleDays({
          mode: "month",
          date: calendar.selectedDate,
          firstDayOfWeek: calendar.firstDayOfWeek,
        })}
      >
        {(day) => <MonthCell day={day} />}
      </For>
    </div>
  );
}

/** All-day events, then timed events, then tasks, like Google Calendar. */
function MonthCell(props: { day: Date }) {
  const calendar = useCalendar();
  const items = () => [
    ...allDayEventsOnDay(calendar.visibleEvents, props.day).map(
      (viewEvent) => () => <AllDayEventChip viewEvent={viewEvent} />,
    ),
    ...timedEventsOnDay(calendar.visibleEvents, props.day).map(
      (viewEvent) => () => <EventRow viewEvent={viewEvent} />,
    ),
    ...(calendar.visibleTasksByDay.get(dayKey(props.day)) ?? []).map(
      (task) => () => <TaskChip task={task} compact />,
    ),
  ];
  const hiddenCount = () => items().length - MONTH_CELL_ITEM_LIMIT;
  return (
    <div
      class={[
        "oogle-month-cell",
        {
          "is-other-month": !isSameMonth(props.day, calendar.selectedDate),
          "is-today": isSameDay(props.day, calendar.today),
          "is-selected": isSameDay(props.day, calendar.selectedDate),
        },
      ]}
      data-day-key={dayKey(props.day)}
      // A click selects the day, a double click starts an all-day event.
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          calendar.actions.selectDate(props.day);
        }
      }}
      onDblClick={(event) => {
        if (event.target === event.currentTarget) {
          calendar.actions.startDraft(
            newEventTimes({ day: props.day, allDay: true }),
          );
        }
      }}
      onContextMenu={(event) => {
        if (event.target === event.currentTarget) {
          calendar.actions.openEmptySpaceMenu(event, {
            day: props.day,
            allDay: true,
          });
        }
      }}
    >
      <button
        type="button"
        class="oogle-month-day-number"
        aria-label={calendarFormat.longDate(props.day)}
        onClick={() => calendar.actions.showDay(props.day)}
      >
        {props.day.getDate() === 1
          ? calendarFormat.monthDay(props.day)
          : props.day.getDate()}
      </button>
      <For each={items().slice(0, MONTH_CELL_ITEM_LIMIT)}>
        {(renderItem) => renderItem()}
      </For>
      <Show when={hiddenCount() > 0}>
        <button
          type="button"
          class="oogle-month-more"
          onClick={() => calendar.actions.showDay(props.day)}
        >
          {hiddenCount()} more
        </button>
      </Show>
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

const MODE_NAMES: Record<CalendarMode, string> = {
  day: "Day",
  week: "Week",
  month: "Month",
};
