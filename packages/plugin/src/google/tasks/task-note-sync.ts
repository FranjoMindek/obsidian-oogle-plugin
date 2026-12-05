import { type App, Notice } from "obsidian";
import { reportFailure } from "../../obsidian/report-failure.ts";
import type { AuthorizedGoogleAccount } from "../accounts/google-account-manager.ts";
import { GoogleTasksClient } from "./google-tasks-client.ts";
import type { GoogleTasksSettings } from "./google-tasks-settings.ts";
import { notePathBasename, parseTaskNote } from "./task-note.ts";
import { PullCursors, pullAccount } from "./task-note-pull.ts";
import { pushNote } from "./task-note-push.ts";
import { TaskNoteStore } from "./task-note-store.ts";

/**
 * Keeps task notes and Google Tasks in sync, both ways: pulls tasks changed
 * in Google into notes, pushes note edits to Google, and applies deletions
 * on either side as the user chose. Only notes with
 * `oogle-push-to-google: true` take part.
 */
export class TaskNoteSync {
  private readonly settings: GoogleTasksSettings;
  private readonly accountsWithTasksAccess: () => readonly AuthorizedGoogleAccount[];
  private readonly store: TaskNoteStore;
  private readonly pullCursors: PullCursors;

  private runningSync: Promise<void> | undefined;
  private lastSyncStartedAtEpochMs = 0;
  /** One push per note at a time. */
  private readonly runningPushesByPath = new Map<string, Promise<void>>();

  constructor({
    vault,
    deviceStorage,
    settings,
    accountsWithTasksAccess,
  }: {
    vault: TaskNoteVault;
    /** Per device storage for when each list was last pulled. */
    deviceStorage: Pick<App, "loadLocalStorage" | "saveLocalStorage">;
    settings: GoogleTasksSettings;
    /** Accounts with Tasks access on this device, see `GoogleAccountManager.accountsWithAccessTo`. */
    accountsWithTasksAccess: () => readonly AuthorizedGoogleAccount[];
  }) {
    this.settings = settings;
    this.accountsWithTasksAccess = accountsWithTasksAccess;
    this.store = new TaskNoteStore({ vault, settings });
    this.pullCursors = new PullCursors(deviceStorage);
  }

  /** Called every minute, syncs once the configured interval passed. */
  public syncIfIntervalPassed(): void {
    const intervalMs = this.settings.tasksSyncIntervalMinutes * 60_000;
    if (Date.now() - this.lastSyncStartedAtEpochMs >= intervalMs) {
      void this.syncNow();
    }
  }

  /**
   * Pushes a note's edits to Google, or creates its task when it has none
   * yet. Runs after any push of the same note still in flight.
   */
  public handleNoteChanged(path: string): Promise<void> {
    const previous = this.runningPushesByPath.get(path) ?? Promise.resolve();
    const push = previous
      .then(() => this.pushIfSyncing(path))
      .catch((error: unknown) => {
        reportFailure(error, {
          action: `pushing ${path} to Google`,
          notice: `Couldn't send ${notePathBasename(path)} to Google Tasks.`,
        });
      })
      .finally(() => {
        if (this.runningPushesByPath.get(path) === push) {
          this.runningPushesByPath.delete(path);
        }
      });
    this.runningPushesByPath.set(path, push);
    return push;
  }

  /**
   * Deletes the Google task of a note deleted in Obsidian, when the user
   * chose that. Skipped for notes Oogle trashed itself, and while another
   * note still has the same task, e.g. on a device that received a trashed
   * duplicate through vault sync.
   */
  public async handleNoteDeleted(
    path: string,
    /** What the note had before deletion. */
    previousFrontmatter: Record<string, unknown> | undefined,
  ): Promise<void> {
    if (this.store.takeTrashedByOogle(path)) return;
    if (!this.settings.tasksSyncEnabled) return;
    if (this.settings.tasksWhenNoteDeleted !== "delete-task") return;
    const deletedNote = parseTaskNote(previousFrontmatter);
    const { googleTaskId: taskId, googleTaskListId: taskListId } = deletedNote;
    if (!deletedNote.pushToGoogle || !taskId || !taskListId) return;
    if (this.store.notesByGoogleTaskId().notePathsByTaskId.has(taskId)) return;

    const title = deletedNote.title || "The task";
    const account = this.resolveAccount(deletedNote.accountEmail);
    if (!account) {
      new Notice(
        `Couldn't delete ${title} in Google Tasks: its account has no Tasks access on this device.`,
      );
      return;
    }
    try {
      await new GoogleTasksClient(account).deleteTask({ taskListId, taskId });
      new Notice(`Deleted ${title} in Google Tasks.`);
    } catch (error) {
      reportFailure(error, {
        action: `deleting Google task ${taskId}`,
        notice: `Couldn't delete ${title} in Google Tasks.`,
      });
    }
  }

  /** Syncs right away when the user turns sync on. */
  public handleSettingsChanged(): void {
    if (this.settings.tasksSyncEnabled && this.lastSyncStartedAtEpochMs === 0) {
      void this.syncNow({ manual: true });
    }
  }

  /**
   * Pulls every account's tasks changed since the last pull. Does nothing
   * while sync is off. Concurrent calls share the running sync. A manual sync
   * tells the user how it went.
   */
  public syncNow({ manual = false }: { manual?: boolean } = {}): Promise<void> {
    if (!this.settings.tasksSyncEnabled) {
      if (manual) {
        new Notice("Turn on Sync Google Tasks in Oogle settings first.");
      }
      return Promise.resolve();
    }
    this.runningSync ??= this.pullAllAccounts({ manual }).finally(() => {
      this.runningSync = undefined;
    });
    return this.runningSync;
  }

  /** Forgets when lists were last pulled, then pulls every task again. */
  public redownloadAllTasks(): Promise<void> {
    this.pullCursors.forgetAll();
    return this.syncNow({ manual: true });
  }

  /**
   * Creates a task note; its push creates the Google task. Returns the
   * note's path.
   */
  public createTask(task: NewTaskNote): Promise<string> {
    return this.store.createNewNote(task);
  }

  /**
   * Deletes a task: in Google Tasks when it is there, then its note goes to
   * the trash. A task not yet in Google only loses its note.
   */
  public async deleteTask(notePath: string): Promise<void> {
    const note = this.store.noteAt(notePath);
    if (!note) throw new Error(`No task note at ${notePath}`);
    const taskNote = parseTaskNote(note.frontmatter);
    if (taskNote.googleTaskId && taskNote.googleTaskListId) {
      const account = this.resolveAccount(taskNote.accountEmail);
      if (!account) {
        throw new Error(
          `${taskNote.accountEmail ?? "The task's account"} has no Tasks access on this device.`,
        );
      }
      await new GoogleTasksClient(account).deleteTask({
        taskListId: taskNote.googleTaskListId,
        taskId: taskNote.googleTaskId,
      });
    }
    await this.store.trashNote(notePath);
  }

  private async pushIfSyncing(path: string): Promise<void> {
    if (!this.settings.tasksSyncEnabled) return;
    await pushNote({
      path,
      store: this.store,
      settings: this.settings,
      resolveAccount: (accountEmail) => this.resolveAccount(accountEmail),
    });
  }

  private async pullAllAccounts({
    manual,
  }: {
    manual: boolean;
  }): Promise<void> {
    this.lastSyncStartedAtEpochMs = Date.now();
    const { notePathsByTaskId, duplicatePaths } =
      this.store.notesByGoogleTaskId();
    for (const path of duplicatePaths) {
      await this.store.trashNote(path);
    }

    const failedEmails: string[] = [];
    for (const account of this.accountsWithTasksAccess()) {
      try {
        await pullAccount({
          account,
          store: this.store,
          pullCursors: this.pullCursors,
          notePathsByTaskId,
        });
      } catch (error) {
        reportFailure(error, {
          action: `pulling Google Tasks of ${account.email}`,
        });
        failedEmails.push(account.email);
      }
    }

    if (manual) {
      new Notice(
        failedEmails.length === 0
          ? "Google Tasks synced."
          : `Couldn't sync Google Tasks of ${failedEmails.join(", ")}.`,
      );
    }
  }

  /**
   * The account a note's task belongs to: its `google-account`, ignoring
   * case, else the default account, else the only one.
   */
  private resolveAccount(
    accountEmail: string | undefined,
  ): AuthorizedGoogleAccount | undefined {
    const accounts = this.accountsWithTasksAccess();
    const wantedEmail =
      accountEmail?.trim() || this.settings.tasksDefaultAccountEmail;
    if (wantedEmail) {
      return accounts.find(
        ({ email }) => email.toLowerCase() === wantedEmail.toLowerCase(),
      );
    }
    return accounts.length === 1 ? accounts[0] : undefined;
  }
}

/** A task to create from outside Google, e.g. the calendar. */
export interface NewTaskNote {
  title: string;
  description: string;
  /** `YYYY-MM-DD`, or `null` for no date. */
  due: string | null;
  accountEmail: string;
  taskListTitle: string;
}

/**
 * The notes task sync reads and writes, by vault path. Writes go through
 * Obsidian's atomic APIs in production, see `obsidianTaskNoteVault`.
 */
export interface TaskNoteVault {
  /** Every Markdown note. */
  readonly notes: TaskNoteRecord[];
  /** The file at `path`, if any. */
  noteAt(path: string): TaskNoteRecord | undefined;
  /** A new note holding only `frontmatter`; the body is left for the user. */
  createNote(path: string, frontmatter: Record<string, unknown>): Promise<void>;
  processFrontmatter(
    path: string,
    update: (frontmatter: Record<string, unknown>) => void,
  ): Promise<void>;
  renameNote(path: string, newPath: string): Promise<void>;
  /** Moves the note to the trash the user picked. */
  trashNote(path: string): Promise<void>;
  /** Creates `folder` and its parents when missing. */
  ensureFolder(folder: string): Promise<void>;
  /** The text of a link from `sourcePath` to `path`. */
  linkText(path: string, sourcePath: string): string;
  /** The path of the note a link from `sourcePath` points to. */
  resolveLink(linkPath: string, sourcePath: string): string | undefined;
}

export interface TaskNoteRecord {
  path: string;
  /** Epoch ms. */
  ctime: number;
  /** Epoch ms. */
  mtime: number;
  frontmatter: Record<string, unknown> | undefined;
}
