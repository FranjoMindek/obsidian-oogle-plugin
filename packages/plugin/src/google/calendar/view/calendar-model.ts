import { type App, ConfirmationModal, Menu, Notice, TFile } from "obsidian";
import { createEffect, createMemo, createSignal, flush } from "solid-js";
import type { GoogleAccountManager } from "../../accounts/google-account-manager.ts";
import { featuresFullyGrantedByScopes } from "../../google-features.ts";
import {
  accountsWithTasksOnThisDevice,
  googleTasksClientForAccount,
} from "../../tasks/google-tasks-accounts.ts";
import type { GoogleTaskList } from "../../tasks/google-tasks-client.ts";
import type { GoogleTasksSync } from "../../tasks/google-tasks-sync.ts";
import {
  parseTaskItem,
  type TaskItem,
  tasksByDueDay,
} from "../../tasks/task-items.ts";
import { TASK_NOTE_PROPERTY } from "../../tasks/task-note.ts";
import {
  GOOGLE_EVENT_COLORS,
  GoogleCalendarClient,
  type GoogleCalendarEvent,
  type GoogleCalendarEventPatch,
} from "../google-calendar-client.ts";
import {
  addDays,
  dateFromDayKey,
  dayKey,
  monthGridDays,
  shiftDate,
  startOfDay,
} from "./calendar-dates.ts";
import { newEventTimes, withPatch } from "./calendar-event-edits.ts";
import { DRAFT_EVENT_KEY, type ViewEvent } from "./calendar-events.ts";
import {
  CalendarEventsStore,
  type LoadedEvent,
  type VisibleCalendar,
} from "./calendar-events-store.ts";
import { localeFirstDayOfWeek } from "./calendar-format.ts";
import type {
  CalendarsOfAccount,
  CalendarViewAccount,
  CalendarViewContext,
  DraftKind,
  DraftTask,
  TaskChanges,
  SelectedItem,
  TaskListChoice,
  WritableCalendar,
} from "./calendar-view-context.ts";
import {
  calendarSourceKey,
  type CalendarViewState,
  defaultSourceColor,
  parseCalendarViewState,
  taskListChoiceKey,
  taskListSourceKey,
} from "./calendar-view-state.ts";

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
 * The calendar view's state and behavior, as Solid signals. Create it inside
 * a Solid root: it creates memos and an effect.
 */
export function createCalendarModel({
  app,
  googleAccountManager,
  googleTasksSync,
  startWithSidebar,
}: {
  app: App;
  googleAccountManager: GoogleAccountManager;
  googleTasksSync: GoogleTasksSync;
  /** Narrow views start with the sidebar hidden. */
  startWithSidebar: boolean;
}): CalendarModel {
  const [state, setState] = createSignal<CalendarViewState>(
    parseCalendarViewState(app.loadLocalStorage(VIEW_STATE_STORAGE_KEY)),
  );
  const [now, setNow] = createSignal(new Date());
  const [selectedDate, setSelectedDate] = createSignal(startOfDay(new Date()));
  /**
   * Selected events and tasks. One shows its details; several (picked with
   * Cmd/Ctrl/Shift-click) share group actions.
   */
  const [selectedItems, setSelectedItems] = createSignal<SelectedItem[]>([]);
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
  /** Connected accounts aren't reactive; this changes when they do. */
  const [accountsVersion, setAccountsVersion] = createSignal(0);

  const eventsStore = new CalendarEventsStore({
    googleAccountManager,
    onChange: () => setLoadedEvents(eventsStore.events),
  });

  const updateState = (changes: Partial<CalendarViewState>) => {
    const next = { ...state(), ...changes };
    setState(next);
    app.saveLocalStorage(VIEW_STATE_STORAGE_KEY, next);
  };

  const connectedAccounts = () => {
    accountsVersion();
    return googleAccountManager.connectedAccounts;
  };

  const today = createMemo(() => startOfDay(now()));
  const colorOfSource = (sourceKey: string) =>
    state().colorsBySource[sourceKey] ?? defaultSourceColor(sourceKey);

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
        !state().hiddenSources.includes(taskListSourceKey(task.taskListId)),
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
            !state().hiddenSources.includes(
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
      ({ key }) => key === state().newEventCalendarKey,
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
      if (state().hiddenSources.includes(sourceKey)) return [];
      const color =
        (loaded.event.colorId && GOOGLE_EVENT_COLORS[loaded.event.colorId]) ||
        state().colorsBySource[sourceKey] ||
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
        state().colorsBySource[calendar.key] ??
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
      ({ key }) => key === state().newTaskListKey,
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
  const loadEvents = (force: boolean) =>
    eventsStore.load({
      calendars: visibleCalendars(),
      ...loadRange(),
      force,
    });
  createEffect(
    () => ({ range: loadRange(), calendars: visibleCalendars() }),
    ({ range, calendars }) => void eventsStore.load({ calendars, ...range }),
  );

  const select = (next: SelectedItem | undefined) => {
    setSelection(next);
    setDraft(undefined);
    if (next) setDetailsOpen(true);
  };

  /** Starts a draft; the form mounts fresh and focuses its title. */
  const beginDraft = (next: Draft) => {
    setSelection(undefined);
    setDetailsOpen(true);
    setDraftCount((count) => count + 1);
    setDraft(next);
  };

  const blankEvent = (
    times: Pick<GoogleCalendarEvent, "start" | "end">,
    calendarId: string,
  ): GoogleCalendarEvent => ({
    id: "",
    calendarId,
    summary: "",
    description: "",
    location: "",
    attendees: [],
    organizedBySelf: true,
    reminders: { useDefault: true, overrides: [] },
    ...times,
  });

  /**
   * Starts something new from the calendar: an event first, or a task.
   * Without a calendar to add events to, only a task. `eventOnly` is for
   * what explicitly creates an event, like **Create event**.
   */
  const startDraft = (
    times: Pick<GoogleCalendarEvent, "start" | "end">,
    { eventOnly = false }: { eventOnly?: boolean } = {},
  ) => {
    const calendar = defaultDraftCalendar();
    const canCreateTasks =
      !eventOnly &&
      accountsWithTasksOnThisDevice(googleAccountManager).length > 0;
    const kinds: DraftKind[] = [
      ...(calendar ? (["event"] as const) : []),
      ...(canCreateTasks ? (["task"] as const) : []),
    ];
    const [kind] = kinds;
    if (!kind) {
      new Notice(
        eventOnly
          ? "To create events, connect an account with Calendar access and show one of its calendars."
          : "To create events or tasks, connect an account with Calendar or Tasks access.",
      );
      return;
    }
    beginDraft({
      kinds,
      kind,
      calendarKey: calendar?.key ?? "",
      event: blankEvent(times, calendar?.calendar.id ?? ""),
      task: {
        title: "",
        description: "",
        due:
          times.start.kind === "all-day"
            ? times.start.day
            : dayKey(times.start.instant),
        taskListKey: defaultTaskListKey(),
      },
    });
  };

  /** Starts an event only draft at the next hour of the selected day. */
  const startDraftNow = () => {
    const current = new Date();
    const day = selectedDate();
    const startMinute =
      startOfDay(current).getTime() === day.getTime()
        ? Math.min(23, current.getHours() + 1) * 60
        : 9 * 60;
    startDraft(newEventTimes({ day, allDay: false, startMinute }), {
      eventOnly: true,
    });
  };

  /** A task only draft, e.g. from the sidebar's **Add task**. */
  const startTaskDraft = (due: string | null) => {
    if (accountsWithTasksOnThisDevice(googleAccountManager).length === 0) {
      new Notice("To create tasks, connect an account with Tasks access.");
      return;
    }
    const day = (due && dateFromDayKey(due)) || startOfDay(new Date());
    beginDraft({
      kinds: ["task"],
      kind: "task",
      calendarKey: "",
      event: blankEvent(newEventTimes({ day, allDay: true }), ""),
      task: {
        title: "",
        description: "",
        due,
        taskListKey: defaultTaskListKey(),
      },
    });
  };

  const createDraftEvent = async (
    fields: Pick<GoogleCalendarEvent, "summary" | "location" | "description">,
  ) => {
    const current = draft();
    if (!current) return;
    const writable =
      writableCalendars().find(({ key }) => key === current.calendarKey) ??
      defaultDraftCalendar();
    const account = googleAccountManager.connectedAccounts.find(
      ({ email }) => email === writable?.accountEmail,
    );
    if (!writable || !account) return;
    try {
      const created = await eventsStore.insertEvent({
        calendar: { account, calendar: writable.calendar },
        fields: {
          ...fields,
          start: current.event.start,
          end: current.event.end,
        },
      });
      select({ kind: "event", key: `${writable.key}/${created.event.id}` });
    } catch (error) {
      console.error("Oogle: creating the event failed", error);
      new Notice("Couldn't create the event.");
    }
  };

  const createDraftTask = async (
    fields: Pick<DraftTask, "title" | "description">,
  ) => {
    const current = draft();
    if (!current) return;
    const choice = taskListChoices()?.find(
      ({ key }) => key === current.task.taskListKey,
    );
    if (!choice) {
      new Notice("Pick a task list first.");
      return;
    }
    try {
      const notePath = await googleTasksSync.createTask({
        title: fields.title || "Untitled task",
        description: fields.description,
        due: current.task.due,
        accountEmail: choice.accountEmail,
        taskListTitle: choice.taskList.title,
      });
      select({ kind: "task", key: notePath });
    } catch (error) {
      console.error("Oogle: creating the task note failed", error);
      new Notice("Couldn't create the task.");
    }
  };

  const updateEvent = async (
    viewEvent: ViewEvent,
    patch: GoogleCalendarEventPatch,
  ) => {
    const account = googleAccountManager.connectedAccounts.find(
      ({ email }) => email === viewEvent.accountEmail,
    );
    const loadedEvent = eventsStore.events.find(
      (loaded) =>
        loaded.event.id === viewEvent.event.id &&
        loaded.calendar.id === viewEvent.calendar.id &&
        loaded.accountEmail === viewEvent.accountEmail,
    );
    if (!account || !loadedEvent) return;
    try {
      await eventsStore.patchEvent({ loadedEvent, account, patch });
    } catch (error) {
      console.error("Oogle: saving the event failed", error);
      new Notice(`Couldn't save ${viewEvent.event.summary || "the event"}.`);
      // Puts back what was moved or typed.
      setLoadedEvents([...eventsStore.events]);
    }
  };

  /** Selected events and tasks, as what can be deleted and what can't. */
  const resolveItems = (items: readonly SelectedItem[]) => {
    const events = items.flatMap((item) => {
      if (item.kind !== "event") return [];
      const viewEvent = loadedVisibleEvents().find(
        ({ key }) => key === item.key,
      );
      return viewEvent ? [viewEvent] : [];
    });
    const tasks = items.flatMap((item) => {
      if (item.kind !== "task") return [];
      const task = resolvedTasks().find(
        ({ notePath }) => notePath === item.key,
      );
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
    const content = createFragment((fragment) => {
      fragment.createEl("p", {
        text: `Delete ${deletionSummary({
          events: deletableEvents,
          tasks,
        })} from Google?`,
      });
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
              void deleteAll({ events: deletableEvents, tasks, notifyGuests }),
          ),
      )
      .addCancelButton()
      .open();
  };

  const deleteAll = async ({
    events,
    tasks,
    notifyGuests,
  }: {
    events: readonly ViewEvent[];
    tasks: readonly TaskItem[];
    notifyGuests: boolean;
  }) => {
    let failed = 0;
    for (const viewEvent of events) {
      if (!(await deleteEvent(viewEvent, notifyGuests))) failed++;
    }
    for (const task of tasks) {
      try {
        await googleTasksSync.deleteTask(task.notePath);
      } catch (error) {
        console.error(`Oogle: deleting ${task.notePath} failed`, error);
        failed++;
      }
    }
    setSelectedItems([]);
    if (failed > 0)
      new Notice(`Couldn't delete ${countLabel(failed, "item")}.`);
  };

  /** `true` once deleted. */
  const deleteEvent = async (
    viewEvent: ViewEvent,
    notifyGuests: boolean,
  ): Promise<boolean> => {
    const account = googleAccountManager.connectedAccounts.find(
      ({ email }) => email === viewEvent.accountEmail,
    );
    const loadedEvent = eventsStore.events.find(
      (loaded) =>
        loaded.event.id === viewEvent.event.id &&
        loaded.calendar.id === viewEvent.calendar.id &&
        loaded.accountEmail === viewEvent.accountEmail,
    );
    if (!account || !loadedEvent) return false;
    try {
      await eventsStore.deleteEvent({ loadedEvent, account, notifyGuests });
      return true;
    } catch (error) {
      console.error("Oogle: deleting the event failed", error);
      return false;
    }
  };

  /**
   * Right-click on an event or task: acts on the whole selection when it is
   * part of it, otherwise selects just it.
   */
  const openItemMenu = (mouseEvent: MouseEvent, item: SelectedItem) => {
    mouseEvent.preventDefault();
    if (!isSelected(item)) select(item);
    const items = selectedItems();
    const single = items.length === 1;
    const { deletableEvents, tasks } = resolveItems(items);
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
          .onClick(() => confirmAndDelete(items)),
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
            startDraft(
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
              startDraft(newEventTimes({ day: place.day, allDay: true }), {
                eventOnly: true,
              }),
            ),
        )
        .addItem((menuItem) =>
          menuItem
            .setTitle("Create task")
            .setIcon("list-plus")
            .onClick(() => startTaskDraft(dayKey(place.day))),
        );
    }
    menu.showAtMouseEvent(mouseEvent);
  };

  /** Writes the change to the task note; the push sends it to Google. */
  const updateTask = async (task: TaskItem, changes: TaskChanges) => {
    const note = app.vault.getAbstractFileByPath(task.notePath);
    if (!(note instanceof TFile)) return;
    await app.fileManager.processFrontMatter(
      note,
      (frontmatter: Record<string, unknown>) => {
        if (changes.title !== undefined) {
          frontmatter[TASK_NOTE_PROPERTY.title] = changes.title;
        }
        if (changes.description !== undefined) {
          frontmatter[TASK_NOTE_PROPERTY.description] = changes.description;
        }
        if (changes.completed !== undefined) {
          frontmatter[TASK_NOTE_PROPERTY.completed] = changes.completed;
        }
        if (changes.due !== undefined) {
          frontmatter[TASK_NOTE_PROPERTY.due] = changes.due;
        }
      },
    );
  };

  const loadCalendars = async () => {
    const byAccount = new Map<string, CalendarsOfAccount>();
    await Promise.all(
      googleAccountManager.connectedAccounts.map(async (account) => {
        if (
          !featuresFullyGrantedByScopes(account.grantedScopes).includes(
            "calendar",
          ) ||
          !googleAccountManager.isSignedInOnThisDevice(account.id)
        ) {
          byAccount.set(account.email, { status: "no-access" });
          return;
        }
        try {
          const calendars = await new GoogleCalendarClient({
            getValidAccessToken: () =>
              googleAccountManager.getValidAccessToken(account.id),
          }).listCalendars();
          byAccount.set(account.email, { status: "loaded", calendars });
        } catch (error) {
          console.error(
            `Oogle: loading calendars of ${account.email} failed`,
            error,
          );
          byAccount.set(account.email, { status: "failed" });
        }
      }),
    );
    setCalendarsByAccountEmail(byAccount);
  };

  const loadTaskLists = async () => {
    const byAccount = new Map<string, GoogleTaskList[]>();
    await Promise.all(
      accountsWithTasksOnThisDevice(googleAccountManager).map(
        async (account) => {
          try {
            byAccount.set(
              account.email,
              await googleTasksClientForAccount({
                googleAccountManager,
                account,
              }).listTaskLists(),
            );
          } catch (error) {
            console.error(
              `Oogle: loading task lists of ${account.email} failed`,
              error,
            );
          }
        },
      ),
    );
    setTaskListsByAccountEmail(byAccount);
    // A draft started before the lists arrived gets a list now.
    flush();
    const current = draft();
    if (current && !current.task.taskListKey) {
      setDraft({
        ...current,
        task: { ...current.task, taskListKey: defaultTaskListKey() },
      });
    }
  };

  const loaded = Promise.all([loadCalendars(), loadTaskLists()]).then(() =>
    flush(),
  );

  const context: CalendarViewContext = {
    get today() {
      return today();
    },
    get now() {
      return now();
    },
    get selectedDate() {
      return selectedDate();
    },
    get sidebarOpen() {
      return sidebarOpen();
    },
    get detailsOpen() {
      return detailsOpen();
    },
    get firstDayOfWeek() {
      return localeFirstDayOfWeek();
    },
    get state() {
      return state();
    },
    get visibleTasks() {
      return visibleTasks();
    },
    get visibleTasksByDay() {
      return visibleTasksByDay();
    },
    get selectionCount() {
      return selectedItems().length;
    },
    isSelected,
    get selectedTask() {
      const current = selection();
      return current?.kind === "task"
        ? resolvedTasks().find((task) => task.notePath === current.key)
        : undefined;
    },
    get visibleEvents() {
      return visibleEvents();
    },
    get selectedEvent() {
      const current = selection();
      return current?.kind === "event"
        ? loadedVisibleEvents().find(({ key }) => key === current.key)
        : undefined;
    },
    get draftEvent() {
      return draftEvent();
    },
    get writableCalendars() {
      return writableCalendars();
    },
    get draftKinds() {
      return draft()?.kinds ?? [];
    },
    get draftTask() {
      const current = draft();
      return current?.kind === "task" ? current.task : undefined;
    },
    get draftFormKey() {
      const current = draft();
      return current ? `${draftCount()}-${current.kind}` : undefined;
    },
    get taskListChoices() {
      return taskListChoices();
    },
    get tasksSyncEnabled() {
      return googleTasksSync.settings.tasksSyncEnabled;
    },
    get accounts() {
      return accounts();
    },
    colorOfTask: (task) => colorOfSource(taskListSourceKey(task.taskListId)),
    colorOfSource,
    actions: {
      selectDate: (date) => {
        setSelectedDate(startOfDay(date));
        setSelection(undefined);
        setDraft(undefined);
      },
      showDay: (date) => {
        setSelectedDate(startOfDay(date));
        updateState({ mode: "day" });
      },
      setMode: (mode) => updateState({ mode }),
      stepDate: (direction) =>
        setSelectedDate(
          shiftDate({ mode: state().mode, date: selectedDate(), direction }),
        ),
      goToToday: () => setSelectedDate(startOfDay(new Date())),
      selectTask: (task) =>
        select(task && { kind: "task", key: task.notePath }),
      selectEvent: (viewEvent) =>
        select(viewEvent && { kind: "event", key: viewEvent.key }),
      updateEvent: (viewEvent, patch) => {
        const current = draft();
        if (viewEvent.key === DRAFT_EVENT_KEY && current) {
          setDraft({ ...current, event: withPatch(current.event, patch) });
        } else {
          void updateEvent(viewEvent, patch);
        }
      },
      deleteEvent: (viewEvent) =>
        confirmAndDelete([{ kind: "event", key: viewEvent.key }]),
      deleteSelected: () => confirmAndDelete(selectedItems()),
      toggleSelected: (item) => {
        setDraft(undefined);
        setSelectedItems((items) =>
          items.some(({ kind, key }) => kind === item.kind && key === item.key)
            ? items.filter(
                ({ kind, key }) => kind !== item.kind || key !== item.key,
              )
            : [...items, item],
        );
        setDetailsOpen(true);
      },
      clearSelection: () => setSelectedItems([]),
      openItemMenu,
      openEmptySpaceMenu,
      startDraft: (times) => startDraft(times),
      startDraftNow,
      setDraftCalendar: (calendarKey) => {
        const current = draft();
        if (!current) return;
        setDraft({ ...current, calendarKey });
        updateState({ newEventCalendarKey: calendarKey });
      },
      createDraft: (fields) => void createDraftEvent(fields),
      cancelDraft: () => setDraft(undefined),
      setDraftKind: (kind) => {
        const current = draft();
        if (!current?.kinds.includes(kind)) return;
        setDraft({ ...current, kind });
      },
      startTaskDraft,
      updateDraftTask: (changes) => {
        const current = draft();
        if (!current) return;
        setDraft({ ...current, task: { ...current.task, ...changes } });
        if (changes.taskListKey) {
          updateState({ newTaskListKey: changes.taskListKey });
        }
      },
      createDraftTask: (fields) => void createDraftTask(fields),
      setTaskTab: (taskTab) => updateState({ taskTab }),
      toggleSourceHidden: (sourceKey) =>
        updateState({
          hiddenSources: toggled(state().hiddenSources, sourceKey),
        }),
      setSourceColor: (sourceKey, color) =>
        updateState({
          colorsBySource: { ...state().colorsBySource, [sourceKey]: color },
        }),
      toggleAccountCollapsed: (email) =>
        updateState({
          collapsedAccountEmails: toggled(
            state().collapsedAccountEmails,
            email,
          ),
        }),
      toggleSidebar: () => setSidebarOpen((open) => !open),
      toggleDetails: () => setDetailsOpen((open) => !open),
      updateTask: (task, changes) => void updateTask(task, changes),
      openNote: (task) =>
        void app.workspace.openLinkText(task.notePath, "", "tab"),
    },
  };

  return {
    context,
    refreshTasks: () => setAllTasks(readTaskItems(app)),
    noteRenamed: (oldPath, newPath) =>
      setSelectedItems((items) =>
        items.map((item) =>
          item.kind === "task" && item.key === oldPath
            ? { kind: "task", key: newPath }
            : item,
        ),
      ),
    accountsChanged: () => {
      setAccountsVersion((version) => version + 1);
      void loadCalendars();
      void loadTaskLists();
    },
    minutePassed: () => setNow(new Date()),
    refreshEvents: () => void loadEvents(true),
    loaded,
    startNewEventDraft: () => {
      startDraftNow();
      flush();
    },
    startNewTaskDraft: () => {
      startTaskDraft(dayKey(new Date()));
      flush();
    },
  };
}

/** Task notes, read from the metadata cache. */
function readTaskItems(app: App): TaskItem[] {
  return app.vault.getMarkdownFiles().flatMap((note) => {
    const task = parseTaskItem({
      notePath: note.path,
      frontmatter: app.metadataCache.getFileCache(note)?.frontmatter,
    });
    return task ? [task] : [];
  });
}

function toggled(values: readonly string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((existing) => existing !== value)
    : [...values, value];
}

/** `3 events and 2 tasks`. */
function deletionSummary({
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

/**
 * What is being created. It keeps both the event fields and the task
 * fields, so switching between event and task loses nothing.
 */
interface Draft {
  kinds: DraftKind[];
  kind: DraftKind;
  event: GoogleCalendarEvent;
  /** Empty when no calendar can take events. */
  calendarKey: string;
  task: DraftTask;
}

const VIEW_STATE_STORAGE_KEY = "oogle-calendar-view";
