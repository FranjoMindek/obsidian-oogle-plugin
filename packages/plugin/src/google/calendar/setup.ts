import type OoglePlugin from "../../main.ts";
import { CALENDAR_VIEW_TYPE, CalendarView } from "./view/calendar-view.ts";

/**
 * Registers the calendar view, with a ribbon icon and commands to open it
 * and to create an event or a task in it.
 */
export function setupGoogleCalendar(plugin: OoglePlugin): void {
  plugin.registerView(
    CALENDAR_VIEW_TYPE,
    (leaf) =>
      new CalendarView(leaf, {
        googleAccountManager: plugin.googleAccountManager,
        tasksSettings: plugin.settings,
        taskNotes: plugin.taskNoteSync,
      }),
  );
  plugin.addRibbonIcon("calendar-days", "Open calendar", () => {
    void openCalendarView(plugin);
  });
  plugin.addCommand({
    id: "open-calendar",
    name: "Open calendar",
    callback: () => void openCalendarView(plugin),
  });
  plugin.addCommand({
    id: "create-event",
    name: "Create event",
    callback: async () =>
      (await openCalendarView(plugin))?.startNewEventDraft(),
  });
  plugin.addCommand({
    id: "create-task",
    name: "Create task",
    callback: async () => (await openCalendarView(plugin))?.startNewTaskDraft(),
  });
}

/** Reuses an open calendar tab, else opens one. */
async function openCalendarView(
  plugin: OoglePlugin,
): Promise<CalendarView | undefined> {
  const { workspace } = plugin.app;
  const leaf =
    workspace.getLeavesOfType(CALENDAR_VIEW_TYPE)[0] ??
    workspace.getLeaf("tab");
  await leaf.setViewState({ type: CALENDAR_VIEW_TYPE, active: true });
  await workspace.revealLeaf(leaf);
  return leaf.view instanceof CalendarView ? leaf.view : undefined;
}
