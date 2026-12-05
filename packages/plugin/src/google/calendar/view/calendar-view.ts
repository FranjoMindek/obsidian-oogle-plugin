import { debounce, ItemView, type WorkspaceLeaf } from "obsidian";
import { mountCalendarApp } from "./calendar-app.tsx";
import type { CalendarModel } from "./model/calendar-model.ts";
import type { GoogleAccountManager } from "../../accounts/google-account-manager.ts";
import type { GoogleTasksSettings } from "../../tasks/google-tasks-settings.ts";
import type { CalendarTaskNotes } from "./model/calendar-state.ts";

export const CALENDAR_VIEW_TYPE = "oogle-calendar";

/**
 * The calendar tab. It mounts the Solid app and feeds it Obsidian's events:
 * note changes, renames, account changes and the passing minutes.
 */
export class CalendarView extends ItemView {
  private readonly googleAccountManager: GoogleAccountManager;
  private readonly tasksSettings: GoogleTasksSettings;
  private readonly taskNotes: CalendarTaskNotes;
  private model: CalendarModel | undefined;
  private disposeApp: (() => void) | undefined;

  constructor(
    leaf: WorkspaceLeaf,
    {
      googleAccountManager,
      tasksSettings,
      taskNotes,
    }: {
      googleAccountManager: GoogleAccountManager;
      tasksSettings: GoogleTasksSettings;
      taskNotes: CalendarTaskNotes;
    },
  ) {
    super(leaf);
    this.googleAccountManager = googleAccountManager;
    this.tasksSettings = tasksSettings;
    this.taskNotes = taskNotes;
  }

  override getViewType(): string {
    return CALENDAR_VIEW_TYPE;
  }

  override getDisplayText(): string {
    return "Calendar";
  }

  override getIcon(): string {
    return "calendar-days";
  }

  override async onOpen(): Promise<void> {
    this.contentEl.addClass("oogle-calendar-view");
    const startWithSidebar =
      this.contentEl.clientWidth === 0 ||
      this.contentEl.clientWidth >= NARROW_VIEW_WIDTH;

    const { model, dispose } = mountCalendarApp(this.contentEl, {
      app: this.app,
      googleAccountManager: this.googleAccountManager,
      tasksSettings: this.tasksSettings,
      taskNotes: this.taskNotes,
      startWithSidebar,
    });
    this.model = model;
    this.disposeApp = dispose;

    const refreshTasks = debounce(() => model.refreshTasks(), 200, true);
    this.registerEvent(this.app.metadataCache.on("changed", refreshTasks));
    this.registerEvent(this.app.metadataCache.on("deleted", refreshTasks));
    this.registerEvent(this.app.metadataCache.on("resolved", refreshTasks));
    // Synced task notes get renamed to their task id; keep them selected.
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) =>
        model.noteRenamed(oldPath, file.path),
      ),
    );
    this.register(
      this.googleAccountManager.onAccountsChanged(() =>
        model.accountsChanged(),
      ),
    );
    this.registerDomEvent(this.contentEl, "keydown", (event) => {
      if (event.key === "Escape") {
        model.context.actions.cancelDraft();
        model.context.actions.clearSelection();
      }
      // Like Notion Calendar, unless the user is typing.
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        model.context.selectionCount > 0 &&
        !isTypingTarget(event.target)
      ) {
        event.preventDefault();
        model.context.actions.deleteSelected();
      }
    });
    this.registerInterval(
      window.setInterval(() => model.minutePassed(), 60 * 1_000),
    );
    this.registerInterval(
      window.setInterval(() => model.refreshEvents(), EVENTS_REFRESH_MS),
    );
    await model.loaded;
  }

  override onClose(): Promise<void> {
    this.disposeApp?.();
    this.disposeApp = undefined;
    this.model = undefined;
    return Promise.resolve();
  }

  /** Starts a new event at the next hour of the selected day; for commands. */
  public async startNewEventDraft(): Promise<void> {
    await this.model?.loaded;
    this.model?.startNewEventDraft();
  }

  /** Starts a new task due today; for commands. */
  public async startNewTaskDraft(): Promise<void> {
    await this.model?.loaded;
    this.model?.startNewTaskDraft();
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  const node = target as Node | null;
  return (
    !!node?.instanceOf(HTMLElement) &&
    (node.isContentEditable ||
      node.tagName === "INPUT" ||
      node.tagName === "TEXTAREA" ||
      node.tagName === "SELECT")
  );
}

/** Below this width the sidebar starts hidden. */
const NARROW_VIEW_WIDTH = 700;
/** Picks up changes made elsewhere, e.g. in Google Calendar. */
const EVENTS_REFRESH_MS = 5 * 60 * 1_000;
