import { Show } from "solid-js";
import { isOverdue, type TaskItem } from "../../tasks/task-items.ts";
import { dayKey } from "./calendar-dates.ts";
import { useCalendar } from "./calendar-context.ts";
import { ariaBoolean, Icon, isAddToSelectionClick } from "./ui.tsx";

/**
 * A task as a colored row with a check circle. Clicking the circle completes
 * the task, clicking the rest selects it. Late tasks show in red.
 */
export function TaskChip(props: { task: TaskItem; compact?: boolean }) {
  const calendar = useCalendar();
  const item = () => ({ kind: "task" as const, key: props.task.notePath });
  const overdue = () => isOverdue(props.task, dayKey(calendar.today));
  return (
    <div
      class={[
        "oogle-task-chip",
        {
          "is-compact": props.compact,
          "is-completed": props.task.completed,
          "is-overdue": overdue(),
          "is-selected": calendar.isSelected(item()),
        },
      ]}
      style={{
        "--oogle-source-color": overdue()
          ? OVERDUE_COLOR
          : calendar.colorOfTask(props.task),
      }}
      role="button"
      tabindex="0"
      aria-label={props.task.title}
      onClick={(event) =>
        isAddToSelectionClick(event)
          ? calendar.actions.toggleSelected(item())
          : calendar.actions.selectTask(props.task)
      }
      onContextMenu={(event) => calendar.actions.openItemMenu(event, item())}
      onKeyDown={(event) => {
        if (event.key === "Enter") calendar.actions.selectTask(props.task);
      }}
    >
      <span
        class="oogle-task-check"
        role="checkbox"
        aria-checked={ariaBoolean(props.task.completed)}
        aria-label={props.task.completed ? "Mark as not done" : "Mark as done"}
        onClick={(event) => {
          event.stopPropagation();
          calendar.actions.updateTask(props.task, {
            completed: !props.task.completed,
          });
        }}
      >
        <Show when={props.task.completed}>
          <Icon name="check" />
        </Show>
      </span>
      <span class="oogle-task-chip-title">
        {props.task.title || "Untitled task"}
      </span>
    </div>
  );
}

/** Obsidian's red, so themes can tune it. */
const OVERDUE_COLOR = "rgb(var(--color-red-rgb))";
