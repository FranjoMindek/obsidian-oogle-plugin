import { flush } from "solid-js";
import { dayKey, shiftDate, startOfDay } from "../calendar-dates.ts";
import { eventRefOf } from "../calendar-event-changes.ts";
import { localeFirstDayOfWeek } from "../calendar-format.ts";
import type { CalendarViewContext } from "../calendar-view-context.ts";
import { taskListSourceKey } from "../calendar-view-state.ts";
import { createAccountSources } from "./account-sources.ts";
import {
  type CalendarModelDeps,
  createCalendarState,
  readTaskItems,
} from "./calendar-state.ts";
import { createContextMenus } from "./context-menus.ts";
import { createDeleteActions } from "./delete-actions.ts";
import { createDraftActions } from "./draft-actions.ts";
import { createEventActions } from "./event-actions.ts";
import { createTaskActions } from "./task-actions.ts";

/** What the view tells the model about, from Obsidian events. */
export interface CalendarModel {
  context: CalendarViewContext;
  /** Task notes changed; re-read them. */
  refreshTasks: () => void;
  /** A note was renamed; a selected task note stays selected. */
  noteRenamed: (oldPath: string, newPath: string) => void;
  accountsChanged: () => void;
  /** Called every minute: moves the now line and, at midnight, today. */
  minutePassed: () => void;
  /** Reloads events, for changes made elsewhere. */
  refreshEvents: () => void;
  /** Settles once calendars and task lists first loaded. */
  loaded: Promise<void>;
  startNewEventDraft: () => void;
  startNewTaskDraft: () => void;
}

/**
 * The calendar view's state and behavior, as Solid signals: the state, and
 * one slice of actions per job. Create it inside a Solid root.
 */
export function createCalendarModel(
  deps: CalendarModelDeps & {
    /** Narrow views start with the sidebar hidden. */
    startWithSidebar: boolean;
  },
): CalendarModel {
  const state = createCalendarState(deps);
  const drafts = createDraftActions(state, deps);
  const deletion = createDeleteActions(state, deps);
  const sources = createAccountSources(state, drafts, deps);

  const context: CalendarViewContext = {
    get today() {
      return state.today();
    },
    get now() {
      return state.now();
    },
    get selectedDate() {
      return state.selectedDate();
    },
    get sidebarOpen() {
      return state.sidebarOpen();
    },
    get detailsOpen() {
      return state.detailsOpen();
    },
    get firstDayOfWeek() {
      return localeFirstDayOfWeek();
    },
    get state() {
      return state.viewState();
    },
    get visibleTasks() {
      return state.visibleTasks();
    },
    get visibleTasksByDay() {
      return state.visibleTasksByDay();
    },
    get selectionCount() {
      return state.selectedItems().length;
    },
    isSelected: state.isSelected,
    get selectedTask() {
      const current = state.selection();
      return current?.kind === "task"
        ? state.resolvedTasks().find((task) => task.notePath === current.key)
        : undefined;
    },
    get visibleEvents() {
      return state.visibleEvents();
    },
    get selectedEvent() {
      const current = state.selection();
      return current?.kind === "event"
        ? state.loadedVisibleEvents().find(({ key }) => key === current.key)
        : undefined;
    },
    get draftEvent() {
      return state.draftEvent();
    },
    seriesOf: (viewEvent) => state.eventChanges.seriesOf(eventRefOf(viewEvent)),
    get writableCalendars() {
      return state.writableCalendars();
    },
    get draftKinds() {
      return state.draft()?.kinds ?? [];
    },
    get draftTask() {
      const current = state.draft();
      return current?.kind === "task" ? current.task : undefined;
    },
    get draftFormKey() {
      const current = state.draft();
      return current ? `${state.draftCount()}-${current.kind}` : undefined;
    },
    get taskListChoices() {
      return state.taskListChoices();
    },
    get tasksSyncEnabled() {
      return deps.tasksSettings.tasksSyncEnabled;
    },
    get accounts() {
      return state.accounts();
    },
    colorOfTask: (task) =>
      state.colorOfSource(taskListSourceKey(task.taskListId)),
    colorOfSource: state.colorOfSource,
    actions: {
      ...createEventActions(state, deps),
      ...drafts.actions,
      ...createTaskActions(deps),
      ...createContextMenus({ state, drafts, deletion }),
      deleteEvent: (viewEvent) =>
        deletion.confirmAndDelete([{ kind: "event", key: viewEvent.key }]),
      deleteSelected: () => deletion.confirmAndDelete(state.selectedItems()),
      selectDate: (date) => {
        state.setSelectedDate(startOfDay(date));
        state.setSelection(undefined);
        state.setDraft(undefined);
      },
      showDay: (date) => {
        state.setSelectedDate(startOfDay(date));
        state.updateViewState({ mode: "day" });
      },
      setMode: (mode) => state.updateViewState({ mode }),
      stepDate: (direction) =>
        state.setSelectedDate(
          shiftDate({
            mode: state.viewState().mode,
            date: state.selectedDate(),
            direction,
          }),
        ),
      goToToday: () => state.setSelectedDate(startOfDay(new Date())),
      selectTask: (task) =>
        state.select(task && { kind: "task", key: task.notePath }),
      selectEvent: (viewEvent) =>
        state.select(viewEvent && { kind: "event", key: viewEvent.key }),
      toggleSelected: (item) => {
        state.setDraft(undefined);
        state.setSelectedItems((items) =>
          items.some(({ kind, key }) => kind === item.kind && key === item.key)
            ? items.filter(
                ({ kind, key }) => kind !== item.kind || key !== item.key,
              )
            : [...items, item],
        );
        state.setDetailsOpen(true);
      },
      clearSelection: () => state.setSelectedItems([]),
      setTaskTab: (taskTab) => state.updateViewState({ taskTab }),
      toggleSourceHidden: (sourceKey) =>
        state.updateViewState({
          hiddenSources: toggled(state.viewState().hiddenSources, sourceKey),
        }),
      setSourceColor: (sourceKey, color) =>
        state.updateViewState({
          colorsBySource: {
            ...state.viewState().colorsBySource,
            [sourceKey]: color,
          },
        }),
      toggleAccountCollapsed: (email) =>
        state.updateViewState({
          collapsedAccountEmails: toggled(
            state.viewState().collapsedAccountEmails,
            email,
          ),
        }),
      toggleSidebar: () => state.setSidebarOpen((open) => !open),
      toggleDetails: () => state.setDetailsOpen((open) => !open),
    },
  };

  return {
    context,
    refreshTasks: () => state.setAllTasks(readTaskItems(deps.app)),
    noteRenamed: (oldPath, newPath) =>
      state.setSelectedItems((items) =>
        items.map((item) =>
          item.kind === "task" && item.key === oldPath
            ? { kind: "task", key: newPath }
            : item,
        ),
      ),
    accountsChanged: () => {
      state.setAccountsVersion((version) => version + 1);
      void sources.loadAll();
    },
    minutePassed: () => state.setNow(new Date()),
    refreshEvents: () => void state.eventChanges.reloadEvents(),
    loaded: sources.loadAll(),
    startNewEventDraft: () => {
      drafts.startDraftNow();
      flush();
    },
    startNewTaskDraft: () => {
      drafts.actions.startTaskDraft(dayKey(new Date()));
      flush();
    },
  };
}

function toggled(values: readonly string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((existing) => existing !== value)
    : [...values, value];
}
