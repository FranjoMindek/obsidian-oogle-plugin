import type { App } from "obsidian";
import { createEffect, createMemo, createSignal } from "solid-js";
import type { GoogleAccountManager } from "../../../accounts/google-account-manager.ts";
import type { GoogleTaskList } from "../../../tasks/google-tasks-client.ts";
import type { GoogleTasksSync } from "../../../tasks/google-tasks-sync.ts";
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
  CalendarEventsStore,
  type LoadedEvent,
  type VisibleCalendar,
} from "../calendar-events-store.ts";
import { localeFirstDayOfWeek } from "../calendar-format.ts";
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
  googleTasksSync: GoogleTasksSync;
}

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
  googleTasksSync,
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
  const [loadedEvents, setLoadedEvents] = createSignal<readonly LoadedEvent[]>(
    [],
  );
  /**
   * Series of occurrences shown in details, by view key of the occurrence;
   * `null` while loading or when it couldn't load.
   */
  const [seriesByEventKey, setSeriesByEventKey] = createSignal(
    new Map<string, GoogleCalendarEvent | null>(),
  );
  /** Connected accounts aren't reactive; this changes when they do. */
  const [accountsVersion, setAccountsVersion] = createSignal(0);

  const eventsStore = new CalendarEventsStore({
    googleAccountManager,
    onChange: () => setLoadedEvents(eventsStore.events),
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

  const today = createMemo(() => startOfDay(now()));
  const colorOfSource = (sourceKey: string) =>
    viewState().colorsBySource[sourceKey] ?? defaultSourceColor(sourceKey);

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
    connectedAccounts().flatMap((account) => {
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
        .map((calendar) => ({ account, calendar }));
    }),
  );

  const writableCalendars = createMemo((): WritableCalendar[] =>
    visibleCalendars()
      .filter(({ calendar }) => calendar.canEditEvents)
      .map(({ account, calendar }) => ({
        key: calendarSourceKey({
          accountEmail: account.email,
          calendarId: calendar.id,
        }),
        accountEmail: account.email,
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
    loadedEvents().flatMap((loaded) => {
      const sourceKey = calendarSourceKey({
        accountEmail: loaded.accountEmail,
        calendarId: loaded.calendar.id,
      });
      if (viewState().hiddenSources.includes(sourceKey)) return [];
      const color =
        (loaded.event.colorId && GOOGLE_EVENT_COLORS[loaded.event.colorId]) ||
        viewState().colorsBySource[sourceKey] ||
        loaded.calendar.backgroundColor ||
        defaultSourceColor(sourceKey);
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
      color:
        viewState().colorsBySource[calendar.key] ??
        calendar.calendar.backgroundColor ??
        defaultSourceColor(calendar.key),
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
    const settings = googleTasksSync.settings;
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
    ({ range, calendars }) => void eventsStore.load({ calendars, ...range }),
  );
  /** Loads the events in view again, e.g. for changes made elsewhere. */
  const reloadEvents = () => {
    setSeriesByEventKey(new Map());
    return eventsStore.load({
      calendars: visibleCalendars(),
      ...loadRange(),
      force: true,
    });
  };

  /** The loaded event behind a view event, with its account. */
  const loadedEventOf = (viewEvent: ViewEvent) => {
    const account = googleAccountManager.connectedAccounts.find(
      ({ email }) => email === viewEvent.accountEmail,
    );
    const loadedEvent = eventsStore.events.find(
      (loaded) =>
        loaded.event.id === viewEvent.event.id &&
        loaded.calendar.id === viewEvent.calendar.id &&
        loaded.accountEmail === viewEvent.accountEmail,
    );
    return account && loadedEvent ? { account, loadedEvent } : undefined;
  };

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
    seriesByEventKey,
    setSeriesByEventKey,
    setAccountsVersion,
    eventsStore,
    setLoadedEvents,
    loadedVisibleEvents,
    visibleEvents,
    writableCalendars,
    defaultDraftCalendar,
    taskListChoices,
    defaultTaskListKey,
    accounts,
    colorOfSource,
    reloadEvents,
    loadedEventOf,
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
