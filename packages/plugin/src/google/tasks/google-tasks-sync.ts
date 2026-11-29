import { type App, Notice } from "obsidian";
import type { GoogleAccountManager } from "../accounts/google-account-manager.ts";
import type { GoogleAccount } from "../accounts/google-account.ts";
import { featuresFullyGrantedByScopes } from "../google-features.ts";
import { GoogleTasksClient } from "./google-tasks-client.ts";
import type { GoogleTasksSettings } from "./google-tasks-settings.ts";
import {
  findTaskNotesByGoogleTaskId,
  type TaskNotesByGoogleTaskId,
  TaskNoteWriter,
} from "./task-note-writer.ts";

export type TasksSyncTrigger = "manual" | "automatic";

/**
 * Pulls Google Tasks into task notes, for every connected account with
 * Tasks access on this device. Only tasks changed since the last pull of a
 * list are fetched.
 */
export class GoogleTasksSync {
  private readonly app: App;
  private readonly settings: GoogleTasksSettings;
  private readonly googleAccountManager: GoogleAccountManager;
  private readonly taskNoteWriter: TaskNoteWriter;

  private runningSync: Promise<void> | undefined;
  private lastSyncStartedAtEpochMs = 0;

  constructor(
    app: App,
    {
      settings,
      googleAccountManager,
    }: {
      settings: GoogleTasksSettings;
      googleAccountManager: GoogleAccountManager;
    },
  ) {
    this.app = app;
    this.settings = settings;
    this.googleAccountManager = googleAccountManager;
    this.taskNoteWriter = new TaskNoteWriter(app, { settings });
  }

  /** Called every minute, syncs once the configured interval passed. */
  public syncIfIntervalPassed(): void {
    const intervalMs = this.settings.tasksSyncIntervalMinutes * 60_000;
    if (Date.now() - this.lastSyncStartedAtEpochMs >= intervalMs) {
      void this.syncAllAccounts({ trigger: "automatic" });
    }
  }

  /** Concurrent calls share the running sync. */
  public syncAllAccounts({
    trigger,
  }: {
    trigger: TasksSyncTrigger;
  }): Promise<void> {
    this.runningSync ??= this.pullAllAccounts({ trigger }).finally(() => {
      this.runningSync = undefined;
    });
    return this.runningSync;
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
    const taskNotesByGoogleTaskId = findTaskNotesByGoogleTaskId(this.app);
    const failedEmails: string[] = [];

    for (const account of this.accountsToSync()) {
      try {
        await this.pullAccount({ account, taskNotesByGoogleTaskId });
      } catch (error) {
        console.error(
          `Oogle: pulling Google Tasks of ${account.email} failed`,
          error,
        );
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

  private accountsToSync(): GoogleAccount[] {
    return this.googleAccountManager.connectedAccounts.filter(
      (account) =>
        featuresFullyGrantedByScopes(account.grantedScopes).includes("tasks") &&
        this.googleAccountManager.isSignedInOnThisDevice(account.id),
    );
  }

  private async pullAccount({
    account,
    taskNotesByGoogleTaskId,
  }: {
    account: GoogleAccount;
    taskNotesByGoogleTaskId: TaskNotesByGoogleTaskId;
  }): Promise<void> {
    const client = new GoogleTasksClient({
      getValidAccessToken: () =>
        this.googleAccountManager.getValidAccessToken(account.id),
    });
    const lastPulledAtByTaskList = loadLastPulledAtByTaskList(this.app);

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

function loadLastPulledAtByTaskList(app: App): LastPulledAtByTaskList {
  const stored: unknown = app.loadLocalStorage(LAST_PULLED_AT_STORAGE_KEY);
  if (typeof stored !== "object" || stored === null) return {};
  return Object.fromEntries(
    Object.entries(stored).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function saveLastPulledAtByTaskList(
  app: App,
  lastPulledAtByTaskList: LastPulledAtByTaskList,
): void {
  app.saveLocalStorage(LAST_PULLED_AT_STORAGE_KEY, lastPulledAtByTaskList);
}

const LAST_PULLED_AT_STORAGE_KEY = "oogle-google-tasks-last-pulled-at";
