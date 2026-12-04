import type { TaskItem } from "../../tasks/task-items.ts";
import type {
  GoogleCalendar,
  GoogleCalendarEvent,
  GoogleCalendarEventPatch,
} from "../google-calendar-client.ts";
import type { GoogleTaskList } from "../../tasks/google-tasks-client.ts";
import type { ViewEvent } from "./calendar-events.ts";
import type { CalendarMode, WeekdayIndex } from "./calendar-dates.ts";
import type { CalendarViewState, TaskTab } from "./calendar-view-state.ts";

/**
 * Everything the components render from, and what they can ask the view to
 * do. Fields are reactive: reading one inside JSX or a memo tracks it.
 */
export interface CalendarViewContext {
  today: Date;
  /** Updated every minute, for the now line. */
  now: Date;
  selectedDate: Date;
  sidebarOpen: boolean;
  detailsOpen: boolean;
  firstDayOfWeek: WeekdayIndex;
  state: CalendarViewState;
  /** Tasks of visible task lists. */
  visibleTasks: TaskItem[];
  /** Visible tasks by `due`. */
  visibleTasksByDay: Map<string, TaskItem[]>;
  /** How many events and tasks are selected. */
  selectionCount: number;
  isSelected: (item: SelectedItem) => boolean;
  /** The selected task when exactly one item is selected. */
  selectedTask: TaskItem | undefined;
  /** Events of visible calendars in the days loaded, colored, and the draft. */
  visibleEvents: ViewEvent[];
  selectedEvent: ViewEvent | undefined;
  /** An event being created, shown in the grid and the details panel. */
  draftEvent: ViewEvent | undefined;
  /** The series of an occurrence, once `loadSeries` fetched it. */
  seriesOf: (viewEvent: ViewEvent) => GoogleCalendarEvent | undefined;
  /** Visible calendars the user can add events to. */
  writableCalendars: WritableCalendar[];
  /** What the draft can become; the first is the default. */
  draftKinds: DraftKind[];
  /** The draft while it is a task. */
  draftTask: DraftTask | undefined;
  /**
   * Changes when a new draft starts or switches kind, so its form mounts
   * fresh and takes focus; edits keep it.
   */
  draftFormKey: string | undefined;
  /** Task lists of accounts with Tasks access, `undefined` while loading. */
  taskListChoices: TaskListChoice[] | undefined;
  /** New tasks need Tasks sync, which creates them in Google. */
  tasksSyncEnabled: boolean;
  accounts: CalendarViewAccount[];
  colorOfTask: (task: TaskItem) => string;
  colorOfSource: (sourceKey: string) => string;
  actions: CalendarViewActions;
}

export type DraftKind = "event" | "task";

/** An event by its view key, or a task by its note path. */
export interface SelectedItem {
  kind: "event" | "task";
  key: string;
}

export interface DraftTask {
  title: string;
  description: string;
  /** `YYYY-MM-DD`, or `null` for no date. */
  due: string | null;
  /** A `taskListChoiceKey`. */
  taskListKey: string;
}

export interface TaskListChoice {
  key: string;
  accountEmail: string;
  taskList: GoogleTaskList;
}

export interface WritableCalendar {
  /** A `calendarSourceKey`. */
  key: string;
  accountEmail: string;
  calendar: GoogleCalendar;
}

export interface CalendarViewAccount {
  email: string;
  calendars: CalendarsOfAccount;
  /** Task lists that have task notes. */
  taskLists: { id: string; title: string }[];
}

export type CalendarsOfAccount =
  | { status: "loading" }
  | { status: "loaded"; calendars: GoogleCalendar[] }
  | { status: "failed" }
  | { status: "no-access" };

export interface CalendarViewActions {
  selectDate: (date: Date) => void;
  showDay: (date: Date) => void;
  setMode: (mode: CalendarMode) => void;
  stepDate: (direction: -1 | 1) => void;
  goToToday: () => void;
  selectTask: (task: TaskItem | undefined) => void;
  selectEvent: (viewEvent: ViewEvent | undefined) => void;
  /**
   * Saves in Google; the view shows what Google stored. For the draft, only
   * changes the draft.
   */
  updateEvent: (viewEvent: ViewEvent, patch: GoogleCalendarEventPatch) => void;
  /**
   * Opens **Custom repeat** for the event, starting from `recurrence`, and
   * saves the rule picked.
   */
  chooseCustomRepeat: (viewEvent: ViewEvent, recurrence: string[]) => void;
  /** Asks to confirm, then deletes the event in Google. */
  deleteEvent: (viewEvent: ViewEvent) => void;
  /** Asks to confirm, then deletes every selected event and task. */
  deleteSelected: () => void;
  /** Cmd/Ctrl/Shift-click: adds an item to the selection or takes it out. */
  toggleSelected: (item: SelectedItem) => void;
  clearSelection: () => void;
  /** Fetches the series of an occurrence, for `seriesOf`. */
  loadSeries: (viewEvent: ViewEvent) => void;
  /** Right-click on an event or task. */
  openItemMenu: (mouseEvent: MouseEvent, item: SelectedItem) => void;
  /** Right-click on empty calendar space. */
  openEmptySpaceMenu: (
    mouseEvent: MouseEvent,
    place: { day: Date; minute: number } | { day: Date; allDay: true },
  ) => void;
  /** Starts a new event with these times, replacing any draft. */
  startDraft: (times: Pick<GoogleCalendarEvent, "start" | "end">) => void;
  /** Starts an event only draft at the next hour of the selected day. */
  startDraftNow: () => void;
  setDraftCalendar: (calendarKey: string) => void;
  /** Creates the draft in Google with the form's text fields. */
  createDraft: (
    fields: Pick<GoogleCalendarEvent, "summary" | "location" | "description">,
  ) => void;
  cancelDraft: () => void;
  /** Switches the draft between event and task. */
  setDraftKind: (kind: DraftKind) => void;
  /** Starts a task only draft, due that day or undated. */
  startTaskDraft: (due: string | null) => void;
  updateDraftTask: (changes: Partial<DraftTask>) => void;
  /** Creates the task note with the form's text fields. */
  createDraftTask: (fields: Pick<DraftTask, "title" | "description">) => void;

  setTaskTab: (tab: TaskTab) => void;
  toggleSourceHidden: (sourceKey: string) => void;
  setSourceColor: (sourceKey: string, color: string) => void;
  toggleAccountCollapsed: (email: string) => void;
  toggleSidebar: () => void;
  toggleDetails: () => void;
  updateTask: (task: TaskItem, changes: TaskChanges) => void;
  openNote: (task: TaskItem) => void;
}

/** Edits the view can make. They land in frontmatter and sync from there. */
export interface TaskChanges {
  title?: string;
  description?: string;
  completed?: boolean;
  /** `YYYY-MM-DD`, or `null` to clear. */
  due?: string | null;
}
