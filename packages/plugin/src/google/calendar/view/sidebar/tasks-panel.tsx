import { For, Match, Show, Switch } from "solid-js";
import {
  openTasks,
  overdueTasks,
  tasksDueOn,
} from "../../../tasks/task-items.ts";
import { addDays, dateFromDayKey, dayKey } from "../calendar-dates.ts";
import { calendarFormat } from "../calendar-format.ts";
import { useCalendar } from "../calendar-context.ts";
import { TASK_TABS, type TaskTab } from "../calendar-view-state.ts";
import { TaskChip } from "../task-chip.tsx";
import { IconButton, ariaBoolean } from "../ui.tsx";

/**
 * Tasks in two tabs: late and due today, and every open task by due date. **+** adds a task: due today from **Today**, undated from **All tasks**.
 */
export function TasksPanel() {
  const calendar = useCalendar();
  return (
    <div class={["oogle-sidebar-section", "oogle-task-panel"]}>
      <div class="oogle-task-panel-header">
        <div class="oogle-task-tabs" role="tablist">
          <For each={TASK_TABS}>
            {(tab) => (
              <button
                type="button"
                class={[
                  "oogle-task-tab",
                  { "is-active": calendar.state.taskTab === tab },
                ]}
                role="tab"
                aria-selected={ariaBoolean(calendar.state.taskTab === tab)}
                onClick={() => calendar.actions.setTaskTab(tab)}
              >
                {TASK_TAB_NAMES[tab]}
              </button>
            )}
          </For>
        </div>
        <IconButton
          icon="plus"
          label="Add task"
          onClick={() =>
            calendar.actions.startTaskDraft(
              calendar.state.taskTab === "today"
                ? dayKey(calendar.today)
                : null,
            )
          }
        />
      </div>
      <div class="oogle-task-list">
        <Switch>
          <Match when={calendar.state.taskTab === "today"}>
            <TodayTasks />
          </Match>
          <Match when={calendar.state.taskTab === "all"}>
            <AllOpenTasks />
          </Match>
        </Switch>
      </div>
    </div>
  );
}

/** Late tasks under **Overdue**, then today's, done or not. */
function TodayTasks() {
  const calendar = useCalendar();
  const overdue = () =>
    overdueTasks(calendar.visibleTasks, dayKey(calendar.today));
  const dueToday = () =>
    tasksDueOn(calendar.visibleTasks, dayKey(calendar.today));
  return (
    <Show
      when={overdue().length > 0 || dueToday().length > 0}
      fallback={<div class="oogle-empty-message">Nothing due today.</div>}
    >
      <Show when={overdue().length > 0}>
        <div class={["oogle-task-group-heading", "is-overdue"]}>Overdue</div>
        <For each={overdue()}>{(task) => <TaskChip task={task} />}</For>
        <Show when={dueToday().length > 0}>
          <div class="oogle-task-group-heading">Today</div>
        </Show>
      </Show>
      <For each={dueToday()}>{(task) => <TaskChip task={task} />}</For>
    </Show>
  );
}

/** Grouped under due date headings: overdue, then by day, then no date. */
function AllOpenTasks() {
  const calendar = useCalendar();
  const groups = () => {
    const todayKey = dayKey(calendar.today);
    const byHeading = new Map<
      string,
      { overdue: boolean; tasks: ReturnType<typeof openTasks> }
    >();
    for (const task of openTasks(calendar.visibleTasks)) {
      const heading = dueHeading(task.due, todayKey, calendar.today);
      const group = byHeading.get(heading) ?? {
        overdue: !!task.due && task.due < todayKey,
        tasks: [],
      };
      group.tasks.push(task);
      byHeading.set(heading, group);
    }
    return [...byHeading].map(([heading, group]) => ({ heading, ...group }));
  };
  return (
    <For
      each={groups()}
      fallback={<div class="oogle-empty-message">No open tasks.</div>}
    >
      {(group) => (
        <>
          <div
            class={[
              "oogle-task-group-heading",
              { "is-overdue": group.overdue },
            ]}
          >
            {group.heading}
          </div>
          <For each={group.tasks}>{(task) => <TaskChip task={task} />}</For>
        </>
      )}
    </For>
  );
}

function dueHeading(
  due: string | undefined,
  todayKey: string,
  today: Date,
): string {
  if (!due) return "No date";
  if (due < todayKey) return "Overdue";
  if (due === todayKey) return "Today";
  if (due === dayKey(addDays(today, 1))) return "Tomorrow";
  const date = dateFromDayKey(due);
  return date ? calendarFormat.weekdayMonthDay(date) : due;
}

const TASK_TAB_NAMES: Record<TaskTab, string> = {
  today: "Today",
  all: "All tasks",
};
