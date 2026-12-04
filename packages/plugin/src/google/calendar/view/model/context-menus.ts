import { Menu } from "obsidian";
import { dayKey } from "../calendar-dates.ts";
import { newEventTimes } from "../calendar-event-edits.ts";
import type {
  CalendarViewActions,
  SelectedItem,
} from "../calendar-view-context.ts";
import type { CalendarState } from "./calendar-state.ts";
import { type DeleteActions, deletionSummary } from "./delete-actions.ts";
import type { DraftActions } from "./draft-actions.ts";

/** Right-click menus on events, tasks and empty calendar space. */
export function createContextMenus({
  state,
  drafts,
  deletion,
}: {
  state: CalendarState;
  drafts: DraftActions;
  deletion: DeleteActions;
}) {
  /**
   * Right-click on an event or task: acts on the whole selection when it is
   * part of it, otherwise selects just it.
   */
  const openItemMenu = (mouseEvent: MouseEvent, item: SelectedItem) => {
    mouseEvent.preventDefault();
    if (!state.isSelected(item)) state.select(item);
    const items = state.selectedItems();
    const single = items.length === 1;
    const { deletableEvents, tasks } = deletion.resolveItems(items);
    const deletable = deletableEvents.length + tasks.length;
    new Menu()
      .addItem((menuItem) =>
        menuItem
          .setTitle(
            single
              ? item.kind === "event"
                ? "Delete event"
                : "Delete task"
              : `Delete ${deletionSummary({ events: deletableEvents, tasks })}`,
          )
          .setIcon("trash-2")
          .setWarning(true)
          .setDisabled(deletable === 0)
          .onClick(() => deletion.confirmAndDelete(items)),
      )
      .showAtMouseEvent(mouseEvent);
  };

  /**
   * Right-click on empty space: an hour slot creates an event there; the
   * All-day row and month cells create an all-day event or a task.
   */
  const openEmptySpaceMenu = (
    mouseEvent: MouseEvent,
    place: { day: Date; minute: number } | { day: Date; allDay: true },
  ) => {
    mouseEvent.preventDefault();
    const menu = new Menu();
    if ("minute" in place) {
      menu.addItem((menuItem) =>
        menuItem
          .setTitle("Create event")
          .setIcon("calendar-plus")
          .onClick(() =>
            drafts.startDraft(
              newEventTimes({
                day: place.day,
                allDay: false,
                startMinute: place.minute,
              }),
              { eventOnly: true },
            ),
          ),
      );
    } else {
      menu
        .addItem((menuItem) =>
          menuItem
            .setTitle("Create event")
            .setIcon("calendar-plus")
            .onClick(() =>
              drafts.startDraft(
                newEventTimes({ day: place.day, allDay: true }),
                { eventOnly: true },
              ),
            ),
        )
        .addItem((menuItem) =>
          menuItem
            .setTitle("Create task")
            .setIcon("list-plus")
            .onClick(() => drafts.actions.startTaskDraft(dayKey(place.day))),
        );
    }
    menu.showAtMouseEvent(mouseEvent);
  };

  return {
    openItemMenu,
    openEmptySpaceMenu,
  } satisfies Partial<CalendarViewActions>;
}
