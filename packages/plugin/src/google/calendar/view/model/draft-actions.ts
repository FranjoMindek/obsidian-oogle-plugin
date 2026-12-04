import { Notice } from "obsidian";
import { reportFailure } from "../../../../obsidian/report-failure.ts";
import { accountsWithTasksOnThisDevice } from "../../../tasks/google-tasks-accounts.ts";
import type { GoogleCalendarEvent } from "../../google-calendar-client.ts";
import { dateFromDayKey, dayKey, startOfDay } from "../calendar-dates.ts";
import { newEventTimes } from "../calendar-event-edits.ts";
import type {
  CalendarViewActions,
  DraftKind,
  DraftTask,
} from "../calendar-view-context.ts";
import type {
  CalendarModelDeps,
  CalendarState,
  Draft,
} from "./calendar-state.ts";

export type DraftActions = ReturnType<typeof createDraftActions>;

/**
 * Creating events and tasks: a draft shows in the grid and the details
 * panel, and **Create** saves it in Google.
 */
export function createDraftActions(
  state: CalendarState,
  { googleAccountManager, googleTasksSync }: CalendarModelDeps,
) {
  /** Starts a draft; the form mounts fresh and focuses its title. */
  const beginDraft = (next: Draft) => {
    state.setSelection(undefined);
    state.setDetailsOpen(true);
    state.setDraftCount((count) => count + 1);
    state.setDraft(next);
  };

  /**
   * Starts something new from the calendar: an event first, or a task.
   * Without a calendar to add events to, only a task. `eventOnly` is for
   * what explicitly creates an event, like **Create event**.
   */
  const startDraft = (
    times: Pick<GoogleCalendarEvent, "start" | "end">,
    { eventOnly = false }: { eventOnly?: boolean } = {},
  ) => {
    const calendar = state.defaultDraftCalendar();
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
        taskListKey: state.defaultTaskListKey(),
      },
    });
  };

  /** Starts an event only draft at the next hour of the selected day. */
  const startDraftNow = () => {
    const current = new Date();
    const day = state.selectedDate();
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
        taskListKey: state.defaultTaskListKey(),
      },
    });
  };

  const createDraftEvent = async (
    fields: Pick<GoogleCalendarEvent, "summary" | "location" | "description">,
  ) => {
    const current = state.draft();
    if (!current) return;
    const writable =
      state
        .writableCalendars()
        .find(({ key }) => key === current.calendarKey) ??
      state.defaultDraftCalendar();
    const account = googleAccountManager.connectedAccounts.find(
      ({ email }) => email === writable?.accountEmail,
    );
    if (!writable || !account) return;
    try {
      const created = await state.eventsStore.insertEvent({
        calendar: { account, calendar: writable.calendar },
        fields: {
          ...fields,
          start: current.event.start,
          end: current.event.end,
          recurrence: current.event.recurrence,
        },
      });
      state.select({
        kind: "event",
        key: `${writable.key}/${created.event.id}`,
      });
    } catch (error) {
      reportFailure(error, {
        action: "creating the event",
        notice: "Couldn't create the event.",
      });
    }
  };

  const createDraftTask = async (
    fields: Pick<DraftTask, "title" | "description">,
  ) => {
    const current = state.draft();
    if (!current) return;
    const choice = state
      .taskListChoices()
      ?.find(({ key }) => key === current.task.taskListKey);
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
      state.select({ kind: "task", key: notePath });
    } catch (error) {
      reportFailure(error, {
        action: "creating the task note",
        notice: "Couldn't create the task.",
      });
    }
  };

  /** A draft started before the task lists loaded gets a list once they do. */
  const fillMissingTaskList = () => {
    const current = state.draft();
    if (current && !current.task.taskListKey) {
      state.setDraft({
        ...current,
        task: { ...current.task, taskListKey: state.defaultTaskListKey() },
      });
    }
  };

  const actions = {
    startDraft: (times) => startDraft(times),
    startDraftNow,
    setDraftCalendar: (calendarKey) => {
      const current = state.draft();
      if (!current) return;
      state.setDraft({ ...current, calendarKey });
      state.updateViewState({ newEventCalendarKey: calendarKey });
    },
    createDraft: (fields) => void createDraftEvent(fields),
    cancelDraft: () => state.setDraft(undefined),
    setDraftKind: (kind) => {
      const current = state.draft();
      if (!current?.kinds.includes(kind)) return;
      state.setDraft({ ...current, kind });
    },
    startTaskDraft,
    updateDraftTask: (changes) => {
      const current = state.draft();
      if (!current) return;
      state.setDraft({ ...current, task: { ...current.task, ...changes } });
      if (changes.taskListKey) {
        state.updateViewState({ newTaskListKey: changes.taskListKey });
      }
    },
    createDraftTask: (fields) => void createDraftTask(fields),
  } satisfies Partial<CalendarViewActions>;

  return { actions, startDraft, startDraftNow, fillMissingTaskList };
}

function blankEvent(
  times: Pick<GoogleCalendarEvent, "start" | "end">,
  calendarId: string,
): GoogleCalendarEvent {
  return {
    id: "",
    calendarId,
    summary: "",
    description: "",
    location: "",
    attendees: [],
    organizedBySelf: true,
    reminders: { useDefault: true, overrides: [] },
    recurrence: [],
    ...times,
  };
}
