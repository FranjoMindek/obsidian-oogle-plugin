import { render } from "@solidjs/web";
import type { App } from "obsidian";
import type { GoogleAccountManager } from "../../accounts/google-account-manager.ts";
import type { GoogleTasksSync } from "../../tasks/google-tasks-sync.ts";
import { CalendarContext, useCalendar } from "./calendar-context.ts";
import {
  type CalendarModel,
  createCalendarModel,
} from "./model/calendar-model.ts";
import { DetailsPanel } from "./details-panel.tsx";
import { MainCalendar } from "./main-calendar.tsx";
import { AccountsPanel } from "./sidebar/accounts-panel.tsx";
import { MiniMonth } from "./sidebar/mini-month.tsx";
import { TasksPanel } from "./sidebar/tasks-panel.tsx";
import { IconButton } from "./ui.tsx";

/** Renders the calendar into `containerEl`; returns its model and a dispose. */
export function mountCalendarApp(
  containerEl: HTMLElement,
  deps: {
    app: App;
    googleAccountManager: GoogleAccountManager;
    googleTasksSync: GoogleTasksSync;
    startWithSidebar: boolean;
  },
): { model: CalendarModel; dispose: () => void } {
  let model: CalendarModel | undefined;
  const dispose = render(() => {
    const created = createCalendarModel(deps);
    model = created;
    return (
      <CalendarContext value={created.context}>
        <CalendarApp />
      </CalendarContext>
    );
  }, containerEl);
  if (!model) throw new Error("The calendar model wasn't created.");
  return { model, dispose };
}

/**
 * Google Calendar with Google Tasks, in three columns: a sidebar with a mini
 * month, tasks and accounts; the calendar; and details of the selection.
 */
export function CalendarApp() {
  const calendar = useCalendar();
  const hasSelection = () =>
    !!(
      calendar.selectionCount > 0 ||
      calendar.selectedTask ||
      calendar.selectedEvent ||
      calendar.draftEvent ||
      calendar.draftTask
    );
  return (
    <div
      class={[
        "oogle-calendar",
        {
          "is-sidebar-hidden": !calendar.sidebarOpen,
          "is-details-hidden": !calendar.detailsOpen,
          "has-selection": hasSelection(),
        },
      ]}
    >
      <div class="oogle-calendar-sidebar">
        <div class="oogle-sidebar-top">
          <IconButton
            icon="panel-left"
            label="Hide sidebar"
            onClick={() => calendar.actions.toggleSidebar()}
          />
        </div>
        <MiniMonth />
        {/* Below the mini month: calendars take up to a third, tasks the rest. */}
        <div class="oogle-sidebar-rest">
          <AccountsPanel />
          <TasksPanel />
        </div>
      </div>
      <MainCalendar />
      <DetailsPanel />
    </div>
  );
}
