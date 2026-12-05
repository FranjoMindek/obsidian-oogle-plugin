import { type App, Notice } from "obsidian";
import * as v from "valibot";
import { recordOfValid } from "../../shared/valibot.ts";
import type { AuthorizedGoogleAccount } from "../accounts/google-account-manager.ts";
import {
  type GoogleTask,
  type GoogleTaskList,
  GoogleTasksClient,
} from "./google-tasks-client.ts";
import {
  isSyncedWithGoogle,
  parentsFirst,
  resolveConflict,
  taskNoteTitle,
} from "./task-note.ts";
import type { NotePathsByTaskId, TaskNoteStore } from "./task-note-store.ts";

/**
 * Pulls one account's tasks changed since the last pull of each list into
 * notes: creates, updates and applies deletions. Local edits newer than the
 * Google change are kept, for the push to send.
 */
export async function pullAccount({
  account,
  store,
  pullCursors,
  notePathsByTaskId,
}: {
  account: AuthorizedGoogleAccount;
  store: TaskNoteStore;
  pullCursors: PullCursors;
  /** Updated with notes this pull creates. */
  notePathsByTaskId: NotePathsByTaskId;
}): Promise<void> {
  const client = new GoogleTasksClient(account);
  for (const taskList of await client.listTaskLists()) {
    const cursorKey = `${account.id}/${taskList.id}`;
    // Taken before fetching, so changes made during the pull come next time.
    const pullStartedAt = new Date().toISOString();
    const tasks = await client.listTasks({
      taskListId: taskList.id,
      updatedMin: pullCursors.lastPulledAt(cursorKey),
    });
    for (const task of parentsFirst(tasks)) {
      await writeTask({
        task,
        taskList,
        accountEmail: account.email,
        store,
        notePathsByTaskId,
      });
    }
    pullCursors.save(cursorKey, pullStartedAt);
  }
}

/**
 * When each task list was last pulled, keyed by `accountId/taskListId`.
 * Kept per device in local storage: each device pulls on its own.
 */
export class PullCursors {
  private readonly storage: Pick<App, "loadLocalStorage" | "saveLocalStorage">;

  constructor(storage: Pick<App, "loadLocalStorage" | "saveLocalStorage">) {
    this.storage = storage;
  }

  public lastPulledAt(key: string): string | undefined {
    return this.load()[key];
  }

  public save(key: string, pulledAt: string): void {
    this.storage.saveLocalStorage(LAST_PULLED_AT_STORAGE_KEY, {
      ...this.load(),
      [key]: pulledAt,
    });
  }

  public forgetAll(): void {
    this.storage.saveLocalStorage(LAST_PULLED_AT_STORAGE_KEY, {});
  }

  /** What local storage held; anything invalid is dropped. */
  private load(): Record<string, string> {
    return v.parse(
      recordOfValid(v.string()),
      this.storage.loadLocalStorage(LAST_PULLED_AT_STORAGE_KEY),
    );
  }
}

const LAST_PULLED_AT_STORAGE_KEY = "oogle-google-tasks-last-pulled-at";

async function writeTask({
  task,
  taskList,
  accountEmail,
  store,
  notePathsByTaskId,
}: {
  task: GoogleTask;
  taskList: GoogleTaskList;
  accountEmail: string;
  store: TaskNoteStore;
  notePathsByTaskId: NotePathsByTaskId;
}): Promise<void> {
  const existingPath = notePathsByTaskId.get(task.id);
  if (task.deleted) {
    if (existingPath) await store.applyTaskDeletedInGoogle(existingPath);
  } else if (existingPath) {
    await updateNote({
      path: existingPath,
      task,
      taskList,
      accountEmail,
      store,
      notePathsByTaskId,
    });
  } else {
    const path = await store.createPulledNote({
      task,
      taskList,
      accountEmail,
      notePathsByTaskId,
    });
    notePathsByTaskId.set(task.id, path);
  }
}

async function updateNote({
  path,
  task,
  taskList,
  accountEmail,
  store,
  notePathsByTaskId,
}: {
  path: string;
  task: GoogleTask;
  taskList: GoogleTaskList;
  accountEmail: string;
  store: TaskNoteStore;
  notePathsByTaskId: NotePathsByTaskId;
}): Promise<void> {
  const note = store.noteAt(path);
  if (!note || !isSyncedWithGoogle(note.frontmatter)) return;
  const { winner, conflict } = resolveConflict({
    frontmatter: note.frontmatter,
    noteModifiedAt: note.mtime,
    googleUpdated: task.updated,
  });
  if (winner !== "google") return;
  if (conflict) {
    new Notice(
      `${taskNoteTitle(note)} changed in Google and in Obsidian. Kept the Google version.`,
    );
  }
  await store.writeTaskProperties({
    path,
    task,
    taskList,
    accountEmail,
    parentWikilink: store.parentWikilink({
      parentTaskId: task.parent,
      sourcePath: path,
      notePathsByTaskId,
    }),
  });
}
