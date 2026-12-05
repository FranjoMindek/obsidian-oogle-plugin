import { ConfirmationModal, Notice } from "obsidian";
import { reportFailure } from "../../../../obsidian/report-failure.ts";
import type { TaskItem } from "../../../tasks/task-items.ts";
import { eventRefOf } from "../calendar-event-changes.ts";
import type { ViewEvent } from "../calendar-events.ts";
import type { SelectedItem } from "../calendar-view-context.ts";
import {
  isOccurrence,
  type RecurringScope,
} from "../recurring-event-changes.ts";
import { appendRecurringScopeChoices } from "../recurring-scope.ts";
import type { CalendarModelDeps, CalendarState } from "./calendar-state.ts";

export type DeleteActions = ReturnType<typeof createDeleteActions>;

/** Deleting selected events and tasks in Google, after a confirmation. */
export function createDeleteActions(
  state: CalendarState,
  { app, taskNotes }: CalendarModelDeps,
) {
  /** Selected events and tasks, as what can be deleted and what can't. */
  const resolveItems = (items: readonly SelectedItem[]) => {
    const events = items.flatMap((item) => {
      if (item.kind !== "event") return [];
      const viewEvent = state
        .loadedVisibleEvents()
        .find(({ key }) => key === item.key);
      return viewEvent ? [viewEvent] : [];
    });
    const tasks = items.flatMap((item) => {
      if (item.kind !== "task") return [];
      const task = state
        .resolvedTasks()
        .find(({ notePath }) => notePath === item.key);
      return task ? [task] : [];
    });
    return {
      deletableEvents: events.filter(({ calendar }) => calendar.canEditEvents),
      readOnlyEventCount: events.filter(
        ({ calendar }) => !calendar.canEditEvents,
      ).length,
      tasks,
    };
  };

  /**
   * Confirms, then deletes the events and tasks. With guests, a checkbox (on
   * by default, like Google Calendar) decides whether they're emailed that
   * their event is cancelled. Events of read-only calendars are skipped.
   */
  const confirmAndDelete = (items: readonly SelectedItem[]) => {
    const { deletableEvents, readOnlyEventCount, tasks } = resolveItems(items);
    const count = deletableEvents.length + tasks.length;
    if (count === 0) {
      new Notice("Nothing selected can be deleted.");
      return;
    }
    const hasGuests = deletableEvents.some(({ event }) =>
      event.attendees.some(({ self }) => !self),
    );
    let notifyGuests = hasGuests;
    // One occurrence of a repeating event: which ones go. Several selected
    // items only delete those occurrences.
    const [onlyEvent] = deletableEvents;
    const asksRecurringScope =
      count === 1 && onlyEvent !== undefined && isOccurrence(onlyEvent.event);
    let recurringScope: RecurringScope = "this";
    const content = createFragment((fragment) => {
      fragment.createEl("p", {
        text: `Delete ${deletionSummary({
          events: deletableEvents,
          tasks,
        })} from Google?`,
      });
      if (asksRecurringScope) {
        appendRecurringScopeChoices(fragment, {
          recurringScopes: ["this", "following", "all"],
          onChange: (next) => {
            recurringScope = next;
          },
        });
      }
      if (readOnlyEventCount > 0) {
        fragment.createEl("p", {
          text: `${countLabel(readOnlyEventCount, "event")} on read-only calendars stay.`,
        });
      }
      if (!hasGuests) return;
      const labelEl = fragment.createEl("label", {
        cls: "oogle-confirm-checkbox",
      });
      const checkboxEl = labelEl.createEl("input", {
        attr: { type: "checkbox" },
      });
      checkboxEl.checked = true;
      checkboxEl.addEventListener("change", () => {
        notifyGuests = checkboxEl.checked;
      });
      labelEl.appendText("Email guests that it's cancelled");
    });
    new ConfirmationModal(app)
      .setTitle(count === 1 ? "Delete" : `Delete ${count} items`)
      .setContent(content)
      .addButton((button) =>
        button
          .setButtonText("Delete")
          .setDestructive()
          .setCta()
          .onClick(
            () =>
              void deleteAll({
                events: deletableEvents,
                tasks,
                notifyGuests,
                recurringScope,
              }),
          ),
      )
      .addCancelButton()
      .open();
  };

  const deleteAll = async ({
    events,
    tasks,
    notifyGuests,
    recurringScope,
  }: {
    events: readonly ViewEvent[];
    tasks: readonly TaskItem[];
    notifyGuests: boolean;
    /** For occurrences of repeating events. */
    recurringScope: RecurringScope;
  }) => {
    let failed = 0;
    for (const viewEvent of events) {
      if (!(await deleteEvent(viewEvent, { notifyGuests, recurringScope })))
        failed++;
    }
    for (const task of tasks) {
      try {
        await taskNotes.deleteTask(task.notePath);
      } catch (error) {
        reportFailure(error, { action: `deleting ${task.notePath}` });
        failed++;
      }
    }
    state.setSelectedItems([]);
    if (failed > 0) {
      new Notice(`Couldn't delete ${countLabel(failed, "item")}.`);
    }
  };

  /** `true` once deleted. */
  const deleteEvent = async (
    viewEvent: ViewEvent,
    options: { notifyGuests: boolean; recurringScope: RecurringScope },
  ): Promise<boolean> =>
    (await state.eventChanges.deleteEvent(eventRefOf(viewEvent), options)) ===
    "saved";

  return { resolveItems, confirmAndDelete };
}

/** `3 events and 2 tasks`. */
export function deletionSummary({
  events,
  tasks,
}: {
  events: readonly unknown[];
  tasks: readonly unknown[];
}): string {
  return [
    ...(events.length > 0 ? [countLabel(events.length, "event")] : []),
    ...(tasks.length > 0 ? [countLabel(tasks.length, "task")] : []),
  ].join(" and ");
}

function countLabel(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
