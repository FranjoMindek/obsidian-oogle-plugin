import type { App } from "obsidian";
import { createEffect, createMemo, createSignal } from "solid-js";
import type { GoogleAccountManager } from "../../../accounts/google-account-manager.ts";
import type { GoogleTaskList } from "../../../tasks/google-tasks-client.ts";
import type { GoogleTasksSettings } from "../../../tasks/google-tasks-settings.ts";
import type { TaskNoteSync } from "../../../tasks/task-note-sync.ts";
import {
  parseTaskItem,
  type TaskItem,
  tasksByDueDay,
} from "../../../tasks/task-items.ts";
import {
  GOOGLE_EVENT_COLORS,
  type GoogleCalendarEvent,
} from "../../google-calendar-client.ts";
import { addDays, monthGridDays, startOfDay } from "../calendar-dates.ts";
import { DRAFT_EVENT_KEY, type ViewEvent } from "../calendar-events.ts";
import {
  createCalendarEventChanges,
  googleCalendarClients,
  type VisibleCalendar,
} from "../calendar-event-changes.ts";
import { localeFirstDayOfWeek } from "../calendar-format.ts";
import { askRecurringScope } from "../recurring-scope.ts";
import { reportFailure } from "../../../../obsidian/report-failure.ts";
import type {
  CalendarsOfAccount,
  CalendarViewAccount,
  DraftKind,
  DraftTask,
  SelectedItem,
  TaskListChoice,
  WritableCalendar,
} from "../calendar-view-context.ts";
import {
  calendarSourceKey,
  type CalendarViewState,
  defaultSourceColor,
  parseCalendarViewState,
  taskListChoiceKey,
  taskListSourceKey,
} from "../calendar-view-state.ts";

export type CalendarState = ReturnType<typeof createCalendarState>;

/** The dependencies every part of the model gets. */
export interface CalendarModelDeps {
  app: App;
  googleAccountManager: GoogleAccountManager;
  tasksSettings: GoogleTasksSettings;
  taskNotes: CalendarTaskNotes;
}

/** Creating and deleting tasks from the calendar, see `TaskNoteSync`. */
export type CalendarTaskNotes = Pick<TaskNoteSync, "createTask" | "deleteTask">;

/**
 * What is being created. It keeps both the event fields and the task
 * fields, so switching between event and task loses nothing.
 */
export interface Draft {
  kinds: DraftKind[];
  kind: DraftKind;
  event: GoogleCalendarEvent;
  /** Empty when no calendar can take events. */
  calendarKey: string;
  task: DraftTask;
}

/**
 * The calendar view's signals and what is derived from them, shared by the
 * model's actions. Create it inside a Solid root: it creates memos and an
 * effect that loads events.
 */
export function createCalendarState({
  app,
  googleAccountManager,
  tasksSettings,
  startWithSidebar,
}: CalendarModelDeps & { startWithSidebar: boolean }) {
  const [viewState, setViewState] = createSignal<CalendarViewState>(
    parseCalendarViewState(app.loadLocalStorage(VIEW_STATE_STORAGE_KEY)),
  );
  const [now, setNow] = createSignal(new Date());
  const [selectedDate, setSelectedDate] = createSignal(startOfDay(new Date()));
  /**
   * Selected events and tasks. One shows its details; several (picked with
   * Cmd/Ctrl/Shift-click) share group actions.
   */
  const [selectedItems, setSelectedItems] = createSignal<SelectedItem[]>([]);
  const [draft, setDraft] = createSignal<Draft | undefined>();
  const [draftCount, setDraftCount] = createSignal(0);
  const [sidebarOpen, setSidebarOpen] = createSignal(startWithSidebar);
  const [detailsOpen, setDetailsOpen] = createSignal(true);
  const [allTasks, setAllTasks] = createSignal(readTaskItems(app));
  const [calendarsByAccountEmail, setCalendarsByAccountEmail] = createSignal(
    new Map<string, CalendarsOfAccount>(),
  );
  const [taskListsByAccountEmail, setTaskListsByAccountEmail] = createSignal<
    Map<string, GoogleTaskList[]> | undefined
  >();
  /** Connected accounts aren't reactive; this changes when they do. */
  const [accountsVersion, setAccountsVersion] = createSignal(0);

  const eventChanges = createCalendarEventChanges({
    calendarClientFor: googleCalendarClients(googleAccountManager),
    askRecurringScope: (recurringScopes) =>
      askRecurringScope(app, { recurringScopes }),
    reportFailure,
  });

  /** Changes the view state and remembers it on this device. */
  const updateViewState = (changes: Partial<CalendarViewState>) => {
    const next = { ...viewState(), ...changes };
    setViewState(next);
    app.saveLocalStorage(VIEW_STATE_STORAGE_KEY, next);
  };

  const selection = () => {
    const items = selectedItems();
    return items.length === 1 ? items[0] : undefined;
  };
  const setSelection = (next: SelectedItem | undefined) =>
    setSelectedItems(next ? [next] : []);
  const isSelected = (item: SelectedItem) =>
    selectedItems().some(
      ({ kind, key }) => kind === item.kind && key === item.key,
    );
  /** Selects one item, or nothing, and drops the draft. */
  const select = (next: SelectedItem | undefined) => {
    setSelection(next);
    setDraft(undefined);
    if (next) setDetailsOpen(true);
  };

  const connectedAccounts = () => {
    accountsVersion();
    return googleAccountManager.connectedAccounts;
  };
  const calendarAccounts = () => {
    accountsVersion();
    return googleAccountManager.accountsWithAccessTo("calendar");
  };

  const today = createMemo(() => startOfDay(now()));
  /** Each calendar's color in Google, by source key. */
  const googleColorsBySource = createMemo(() => {
    const colors = new Map<string, string>();
    for (const [accountEmail, calendars] of calendarsByAccountEmail()) {
      if (calendars.status !== "loaded") continue;
      for (const { id, backgroundColor } of calendars.calendars) {
        if (!backgroundColor) continue;
        colors.set(
          calendarSourceKey({ accountEmail, calendarId: id }),
          backgroundColor,
        );
      }
    }
    return colors;
  });

  /** The color picked in Oogle, else the calendar's color in Google. */
  const colorOfSource = (sourceKey: string) =>
    viewState().colorsBySource[sourceKey] ??
    googleColorsBySource().get(sourceKey) ??
    defaultSourceColor(sourceKey);

  /**
   * Task notes, with the list id filled in for tasks not in Google yet: their
   * notes only name the list, so it is looked up in the lists from Google.
   */
  const resolvedTasks = createMemo((): TaskItem[] =>
    allTasks().map((task) => {
      if (task.taskListId) return task;
      const taskListId = taskListsByAccountEmail()
        ?.get(task.accountEmail)
        ?.find(({ title }) => title === task.taskListTitle)?.id;
      return taskListId ? { ...task, taskListId } : task;
    }),
  );

  const visibleTasks = createMemo(() =>
    resolvedTasks().filter(
      (task) =>
        !viewState().hiddenSources.includes(taskListSourceKey(task.taskListId)),
    ),
  );
  const visibleTasksByDay = createMemo(() => tasksByDueDay(visibleTasks()));

  /** Calendars shown, which are also the ones events load from. */
  const visibleCalendars = createMemo((): VisibleCalendar[] =>
    calendarAccounts().flatMap((account) => {
      const calendars = calendarsByAccountEmail().get(account.email);
      if (calendars?.status !== "loaded") return [];
      return calendars.calendars
        .filter(
          (calendar) =>
            !viewState().hiddenSources.includes(
              calendarSourceKey({
                accountEmail: account.email,
                calendarId: calendar.id,
              }),
            ),
        )
        .map((calendar) => ({ accountEmail: account.email, calendar }));
    }),
  );

  const writableCalendars = createMemo((): WritableCalendar[] =>
    visibleCalendars()
      .filter(({ calendar }) => calendar.canEditEvents)
      .map(({ accountEmail, calendar }) => ({
        key: calendarSourceKey({ accountEmail, calendarId: calendar.id }),
        accountEmail,
        calendar,
      })),
  );

  /** The calendar a new event goes to: the last one used, else a primary one. */
  const defaultDraftCalendar = () =>
    writableCalendars().find(
      ({ key }) => key === viewState().newEventCalendarKey,
    ) ??
    writableCalendars().find(({ calendar }) => calendar.primary) ??
    writableCalendars()[0];

  /** Loaded events of calendars still shown, in their colors. */
  const loadedVisibleEvents = createMemo((): ViewEvent[] =>
    eventChanges.events().flatMap((loaded) => {
      const sourceKey = calendarSourceKey({
        accountEmail: loaded.accountEmail,
        calendarId: loaded.calendar.id,
      });
      if (viewState().hiddenSources.includes(sourceKey)) return [];
      const color =
        (loaded.event.colorId && GOOGLE_EVENT_COLORS[loaded.event.colorId]) ||
        colorOfSource(sourceKey);
      return [{ ...loaded, key: `${sourceKey}/${loaded.event.id}`, color }];
    }),
  );

  /** The draft as a view event, in its calendar's color. */
  const draftEvent = createMemo((): ViewEvent | undefined => {
    const current = draft();
    if (current?.kind !== "event") return undefined;
    const calendar =
      writableCalendars().find(({ key }) => key === current.calendarKey) ??
      defaultDraftCalendar();
    if (!calendar) return undefined;
    return {
      key: DRAFT_EVENT_KEY,
      event: { ...current.event, calendarId: calendar.calendar.id },
      accountEmail: calendar.accountEmail,
      calendar: calendar.calendar,
      color: colorOfSource(calendar.key),
    };
  });

  const visibleEvents = createMemo(() => {
    const draftViewEvent = draftEvent();
    return draftViewEvent
      ? [...loadedVisibleEvents(), draftViewEvent]
      : loadedVisibleEvents();
  });

  /** Task lists of accounts with Tasks access, `undefined` while loading. */
  const taskListChoices = createMemo((): TaskListChoice[] | undefined => {
    const byAccount = taskListsByAccountEmail();
    if (!byAccount) return undefined;
    return [...byAccount].flatMap(([accountEmail, taskLists]) =>
      taskLists.map((taskList) => ({
        key: taskListChoiceKey({ accountEmail, taskListId: taskList.id }),
        accountEmail,
        taskList,
      })),
    );
  });

  /**
   * The list new tasks go to: the last one picked, else the Tasks default
   * account and list settings, else the first list.
   */
  const defaultTaskListKey = () => {
    const choices = taskListChoices() ?? [];
    const settings = tasksSettings;
    const remembered = choices.find(
      ({ key }) => key === viewState().newTaskListKey,
    );
    const fromSettings = choices.find(
      ({ accountEmail, taskList }) =>
        (!settings.tasksDefaultAccountEmail ||
          accountEmail === settings.tasksDefaultAccountEmail) &&
        (!settings.tasksDefaultTaskListTitle ||
          taskList.title === settings.tasksDefaultTaskListTitle),
    );
    return (remembered ?? fromSettings ?? choices[0])?.key ?? "";
  };

  /**
   * Connected accounts with their calendars and task lists: the lists from
   * Google once loaded (empty ones too), until then the lists in notes.
   */
  const accounts = createMemo((): CalendarViewAccount[] =>
    connectedAccounts().map(({ email }) => {
      const fromGoogle = taskListsByAccountEmail()?.get(email);
      const taskListsById = new Map<string, string>(
        fromGoogle?.map(({ id, title }) => [id, title]),
      );
      if (!fromGoogle) {
        for (const task of resolvedTasks()) {
          if (task.accountEmail === email && task.taskListId) {
            taskListsById.set(task.taskListId, task.taskListTitle);
          }
        }
      }
      return {
        email,
        calendars: calendarsByAccountEmail().get(email) ?? {
          status: "loading",
        },
        taskLists: [...taskListsById]
          .map(([id, title]) => ({ id, title }))
          .sort((a, b) => a.title.localeCompare(b.title)),
      };
    }),
  );

  // The whole month around the selected day: it covers any day or week in
  // it, and gives the mini month its dots.
  const loadRange = createMemo(() => {
    const days = monthGridDays(selectedDate(), localeFirstDayOfWeek());
    const first = days[0] ?? selectedDate();
    const last = days.at(-1) ?? selectedDate();
    return { timeMin: first, timeMax: addDays(last, 1) };
  });
  createEffect(
    () => ({ range: loadRange(), calendars: visibleCalendars() }),
    ({ range, calendars }) =>
      void eventChanges.loadEvents({ calendars, ...range }),
  );

  return {
    viewState,
    updateViewState,
    now,
    setNow,
    today,
    selectedDate,
    setSelectedDate,
    selectedItems,
    setSelectedItems,
    selection,
    setSelection,
    isSelected,
    select,
    draft,
    setDraft,
    draftCount,
    setDraftCount,
    draftEvent,
    sidebarOpen,
    setSidebarOpen,
    detailsOpen,
    setDetailsOpen,
    setAllTasks,
    resolvedTasks,
    visibleTasks,
    visibleTasksByDay,
    setCalendarsByAccountEmail,
    setTaskListsByAccountEmail,
    setAccountsVersion,
    eventChanges,
    loadedVisibleEvents,
    visibleEvents,
    writableCalendars,
    defaultDraftCalendar,
    taskListChoices,
    defaultTaskListKey,
    accounts,
    colorOfSource,
  };
}

/** Task notes, read from the metadata cache. */
export function readTaskItems(app: App): TaskItem[] {
  return app.vault.getMarkdownFiles().flatMap((note) => {
    const task = parseTaskItem({
      notePath: note.path,
      frontmatter: app.metadataCache.getFileCache(note)?.frontmatter,
    });
    return task ? [task] : [];
  });
}

const VIEW_STATE_STORAGE_KEY = "oogle-calendar-view";
