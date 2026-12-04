import { type App, Notice, TFile } from "obsidian";
import * as v from "valibot";
import { recordOfValid } from "../../shared/valibot.ts";
import type { GoogleAccountManager } from "../accounts/google-account-manager.ts";
import type { GoogleAccount } from "../accounts/google-account.ts";
import {
  accountsWithTasksOnThisDevice,
  googleTasksClientForAccount,
} from "./google-tasks-accounts.ts";
import type { GoogleTasksSettings } from "./google-tasks-settings.ts";
import { parseTaskNote } from "./task-note.ts";
import {
  findTaskNotesByGoogleTaskId,
  type TaskNotesByGoogleTaskId,
} from "./task-note-index.ts";
import type { NewTaskNote, TaskNoteWriter } from "./task-note-writer.ts";
import { reportFailure } from "../../obsidian/report-failure.ts";

export type TasksSyncTrigger = "manual" | "automatic";

/**
 * Pulls Google Tasks into task notes, for every connected account with
 * Tasks access on this device. Only tasks changed since the last pull of a
 * list are fetched. Trashes duplicate notes of the same task first.
 */
export class GoogleTasksSync {
  private readonly app: App;
  readonly settings: GoogleTasksSettings;
  private readonly googleAccountManager: GoogleAccountManager;
  private readonly taskNoteWriter: TaskNoteWriter;

  private runningSync: Promise<void> | undefined;
  private lastSyncStartedAtEpochMs = 0;

  constructor(
    app: App,
    {
      settings,
      googleAccountManager,
      taskNoteWriter,
    }: {
      settings: GoogleTasksSettings;
      googleAccountManager: GoogleAccountManager;
      taskNoteWriter: TaskNoteWriter;
    },
  ) {
    this.app = app;
    this.settings = settings;
    this.googleAccountManager = googleAccountManager;
    this.taskNoteWriter = taskNoteWriter;
  }

  /** Syncs right away when the user turns sync on. */
  public onSettingsChanged(): void {
    if (this.settings.tasksSyncEnabled && this.lastSyncStartedAtEpochMs === 0) {
      void this.syncAllAccounts({ trigger: "manual" });
    }
  }

  /** Called every minute, syncs once the configured interval passed. */
  public syncIfIntervalPassed(): void {
    const intervalMs = this.settings.tasksSyncIntervalMinutes * 60_000;
    if (Date.now() - this.lastSyncStartedAtEpochMs >= intervalMs) {
      void this.syncAllAccounts({ trigger: "automatic" });
    }
  }

  /** Does nothing while sync is off. Concurrent calls share the running sync. */
  public syncAllAccounts({
    trigger,
  }: {
    trigger: TasksSyncTrigger;
  }): Promise<void> {
    if (!this.settings.tasksSyncEnabled) {
      if (trigger === "manual") {
        new Notice("Turn on Sync Google Tasks in Oogle settings first.");
      }
      return Promise.resolve();
    }
    this.runningSync ??= this.pullAllAccounts({ trigger }).finally(() => {
      this.runningSync = undefined;
    });
    return this.runningSync;
  }

  /**
   * Creates a task note; the push creates the Google task. Returns the
   * note's path.
   */
  public async createTask(task: NewTaskNote): Promise<string> {
    return (await this.taskNoteWriter.createNewTaskNote(task)).path;
  }

  /**
   * Deletes a task: in Google Tasks when it is there, then its note goes to
   * the trash. A task not yet in Google only loses its note.
   */
  public async deleteTask(notePath: string): Promise<void> {
    const note = this.app.vault.getAbstractFileByPath(notePath);
    if (!(note instanceof TFile)) return;
    const taskNote = parseTaskNote(
      this.app.metadataCache.getFileCache(note)?.frontmatter,
    );
    if (taskNote.googleTaskId && taskNote.googleTaskListId) {
      const account = accountsWithTasksOnThisDevice(
        this.googleAccountManager,
      ).find(({ email }) => email === taskNote.accountEmail);
      if (!account) {
        throw new Error(
          `${taskNote.accountEmail ?? "The task's account"} has no Tasks access on this device.`,
        );
      }
      await googleTasksClientForAccount({
        googleAccountManager: this.googleAccountManager,
        account,
      }).deleteTask({
        taskListId: taskNote.googleTaskListId,
        taskId: taskNote.googleTaskId,
      });
    }
    await this.taskNoteWriter.trashNote(note);
  }

  /** Forgets when lists were last pulled, then pulls every task again. */
  public redownloadAllTasks(): Promise<void> {
    saveLastPulledAtByTaskList(this.app, {});
    return this.syncAllAccounts({ trigger: "manual" });
  }

  private async pullAllAccounts({
    trigger,
  }: {
    trigger: TasksSyncTrigger;
  }): Promise<void> {
    this.lastSyncStartedAtEpochMs = Date.now();
    const { taskNotesByGoogleTaskId, duplicateNotes } =
      findTaskNotesByGoogleTaskId(this.app);
    await this.taskNoteWriter.trashDuplicateNotes(duplicateNotes);
    const failedEmails: string[] = [];

    for (const account of accountsWithTasksOnThisDevice(
      this.googleAccountManager,
    )) {
      try {
        await this.pullAccount({ account, taskNotesByGoogleTaskId });
      } catch (error) {
        reportFailure(error, {
          action: `pulling Google Tasks of ${account.email}`,
        });
        failedEmails.push(account.email);
      }
    }

    if (trigger === "manual") {
      new Notice(
        failedEmails.length === 0
          ? "Google Tasks synced."
          : `Couldn't sync Google Tasks of ${failedEmails.join(", ")}.`,
      );
    }
  }

  private async pullAccount({
    account,
    taskNotesByGoogleTaskId,
  }: {
    account: GoogleAccount;
    taskNotesByGoogleTaskId: TaskNotesByGoogleTaskId;
  }): Promise<void> {
    const client = googleTasksClientForAccount({
      googleAccountManager: this.googleAccountManager,
      account,
    });
    const lastPulledAtByTaskList = parseLastPulledAtByTaskList(
      this.app.loadLocalStorage(LAST_PULLED_AT_STORAGE_KEY),
    );

    for (const taskList of await client.listTaskLists()) {
      const taskListKey = `${account.id}/${taskList.id}`;
      // Taken before fetching, so changes made during the pull come next time.
      const pullStartedAt = new Date().toISOString();
      const tasks = await client.listTasks({
        taskListId: taskList.id,
        updatedMin: lastPulledAtByTaskList[taskListKey],
      });
      await this.taskNoteWriter.writeTaskNotes({
        tasks,
        taskList,
        accountEmail: account.email,
        taskNotesByGoogleTaskId,
      });
      lastPulledAtByTaskList[taskListKey] = pullStartedAt;
      saveLastPulledAtByTaskList(this.app, lastPulledAtByTaskList);
    }
  }
}

/**
 * When each task list was last pulled, keyed by `accountId/taskListId`.
 * Kept per device in local storage: each device pulls on its own.
 */
type LastPulledAtByTaskList = Record<string, string>;

/** What local storage held; anything invalid is dropped. */
function parseLastPulledAtByTaskList(stored: unknown): LastPulledAtByTaskList {
  return v.parse(recordOfValid(v.string()), stored);
}

function saveLastPulledAtByTaskList(
  app: App,
  lastPulledAtByTaskList: LastPulledAtByTaskList,
): void {
  app.saveLocalStorage(LAST_PULLED_AT_STORAGE_KEY, lastPulledAtByTaskList);
}

const LAST_PULLED_AT_STORAGE_KEY = "oogle-google-tasks-last-pulled-at";
