import { type App, Notice, type TFile } from "obsidian";
import type { GoogleAccountManager } from "../accounts/google-account-manager.ts";
import {
  googleTasksClientForAccount,
  tasksAccountForNote,
} from "./google-tasks-accounts.ts";
import {
  DEFAULT_TASK_LIST_ID,
  type GoogleTask,
  type GoogleTaskList,
  type GoogleTasksClient,
} from "./google-tasks-client.ts";
import { GoogleApiError } from "../google-api.ts";
import type { GoogleTasksSettings } from "./google-tasks-settings.ts";
import {
  googleTaskPatch,
  isSyncedWithGoogle,
  parseTaskNote,
  parseSyncedValuesFromNote,
  syncedValuesHash,
  TASK_NOTE_PROPERTY,
  type TaskNoteSyncedValues,
  taskNoteBasename,
  wikilinkPath,
} from "./task-note.ts";
import { parseTaskNoteTitle, type TaskNoteWriter } from "./task-note-writer.ts";
import { reportFailure } from "../../obsidian/report-failure.ts";

/**
 * Sends task notes to Google: creates tasks for new notes, and moves and
 * patches tasks whose notes changed since the last sync. A newer Google
 * change wins; the next pull applies it.
 */
export class TaskNotePusher {
  private readonly app: App;
  private readonly settings: GoogleTasksSettings;
  private readonly googleAccountManager: GoogleAccountManager;
  private readonly taskNoteWriter: TaskNoteWriter;
  /** One push per note at a time. */
  private readonly runningPushesByNote = new Map<TFile, Promise<void>>();
  /**
   * Tasks created for notes whose metadata may not show the new id yet, so a
   * quick second push doesn't create the task again.
   */
  private readonly createdTaskIdsByNote = new Map<TFile, string>();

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

  /** Runs after any push of the same note still in flight. */
  public pushIfChanged(note: TFile): Promise<void> {
    const previous = this.runningPushesByNote.get(note) ?? Promise.resolve();
    const push = previous
      .then(() => this.pushNote(note))
      .catch((error: unknown) => {
        reportFailure(error, {
          action: `pushing ${note.path} to Google`,
          notice: `Couldn't send ${note.basename} to Google Tasks.`,
        });
      })
      .finally(() => {
        if (this.runningPushesByNote.get(note) === push) {
          this.runningPushesByNote.delete(note);
        }
      });
    this.runningPushesByNote.set(note, push);
    return push;
  }

  private async pushNote(note: TFile): Promise<void> {
    if (!this.settings.tasksSyncEnabled) return;
    const frontmatter: Record<string, unknown> | undefined =
      this.app.metadataCache.getFileCache(note)?.frontmatter;
    if (!isSyncedWithGoogle(frontmatter)) return;

    const taskId = parseTaskNote(frontmatter).googleTaskId;
    if (taskId) {
      this.createdTaskIdsByNote.delete(note);
      await this.updateTask({ note, frontmatter, taskId });
    } else if (!this.createdTaskIdsByNote.has(note)) {
      await this.createTask({ note, frontmatter });
    }
  }

  private async createTask({
    note,
    frontmatter,
  }: {
    note: TFile;
    frontmatter: Record<string, unknown> | undefined;
  }): Promise<void> {
    const account = tasksAccountForNote({
      googleAccountManager: this.googleAccountManager,
      settings: this.settings,
      accountEmail: parseTaskNote(frontmatter).accountEmail,
    });
    if (!account) {
      new Notice(
        `Can't send ${parseTaskNoteTitle(note, frontmatter)} to Google Tasks: set google-account to an account with Tasks access, or pick a default account in Oogle settings.`,
      );
      return;
    }
    const client = googleTasksClientForAccount({
      googleAccountManager: this.googleAccountManager,
      account,
    });
    const noteValues = parseSyncedValuesFromNote(frontmatter);
    // A note without a title property is titled by its file name.
    const values = { ...noteValues, title: noteValues.title || note.basename };
    const taskList = await this.findTaskList({
      client,
      taskListTitle:
        values.taskListTitle || this.settings.tasksDefaultTaskListTitle,
      note,
    });
    if (!taskList) return;
    const parentTaskId = this.parentTaskIdForNote({
      note,
      values,
      taskListId: taskList.id,
    });

    const task = await client.insertTask({
      taskListId: taskList.id,
      parentTaskId: parentTaskId ?? undefined,
      fields: googleTaskPatch(values),
    });
    this.createdTaskIdsByNote.set(note, task.id);

    await this.taskNoteWriter.writeTaskProperties({
      note,
      task,
      taskList,
      accountEmail: account.email,
      parentWikilink: values.parent || undefined,
    });
    await this.renameToTaskId(note, task);
  }

  private async updateTask({
    note,
    frontmatter,
    taskId,
  }: {
    note: TFile;
    frontmatter: Record<string, unknown> | undefined;
    taskId: string;
  }): Promise<void> {
    const taskNote = parseTaskNote(frontmatter);
    const taskListId = taskNote.googleTaskListId;
    if (!taskListId) return;
    const values = parseSyncedValuesFromNote(frontmatter);
    if (syncedValuesHash(values) === taskNote.googleSyncedHash) return;

    const account = tasksAccountForNote({
      googleAccountManager: this.googleAccountManager,
      settings: this.settings,
      accountEmail: parseTaskNote(frontmatter).accountEmail,
    });
    if (!account) {
      new Notice(
        `Can't send ${parseTaskNoteTitle(note, frontmatter)} to Google: connect ${String(frontmatter?.[TASK_NOTE_PROPERTY.googleAccount])} with Tasks access on this device.`,
      );
      return;
    }
    const client = googleTasksClientForAccount({
      googleAccountManager: this.googleAccountManager,
      account,
    });

    const remoteTask = await this.getTaskUnlessDeleted({
      client,
      taskListId,
      taskId,
    });
    if (!remoteTask) {
      await this.taskNoteWriter.applyTaskDeletedInGoogle(note);
      return;
    }
    const googleChangedSinceSync =
      remoteTask.updated !== frontmatter?.[TASK_NOTE_PROPERTY.googleUpdated];
    if (
      googleChangedSinceSync &&
      Date.parse(remoteTask.updated) > note.stat.mtime
    ) {
      return;
    }

    // An emptied or unknown list keeps the task where it is.
    const taskList =
      values.taskListTitle.trim() === ""
        ? await client.getTaskList(taskListId)
        : ((await this.findTaskList({
            client,
            taskListTitle: values.taskListTitle,
            note,
          })) ?? { id: taskListId, title: values.taskListTitle });
    const parentTaskId = this.parentTaskIdForNote({
      note,
      values,
      taskListId: taskList.id,
    });
    if (taskList.id !== taskListId) {
      await client.moveTask({
        taskListId,
        taskId,
        parentTaskId: parentTaskId ?? undefined,
        destinationTaskListId: taskList.id,
      });
    } else if (parentTaskId !== null && parentTaskId !== remoteTask.parent) {
      await client.moveTask({ taskListId, taskId, parentTaskId });
    }

    const pushedTask = await client.patchTask({
      taskListId: taskList.id,
      taskId,
      patch: googleTaskPatch(values),
    });
    if (googleChangedSinceSync) {
      new Notice(
        `${parseTaskNoteTitle(note, frontmatter)} changed in Google and in Obsidian. Kept the Obsidian version.`,
      );
    }
    await this.taskNoteWriter.writeTaskProperties({
      note,
      task: pushedTask,
      taskList,
      accountEmail: account.email,
      parentWikilink: values.parent || undefined,
    });
  }

  /** `undefined` when Google no longer has the task. */
  private async getTaskUnlessDeleted({
    client,
    taskListId,
    taskId,
  }: {
    client: GoogleTasksClient;
    taskListId: string;
    taskId: string;
  }): Promise<GoogleTask | undefined> {
    try {
      const task = await client.getTask({ taskListId, taskId });
      return task.deleted ? undefined : task;
    } catch (error) {
      if (error instanceof GoogleApiError && error.isGone) {
        return undefined;
      }
      throw error;
    }
  }

  /**
   * The list with this title, or Google's default list for an empty title.
   * Tells the user when no list has the title.
   */
  private async findTaskList({
    client,
    taskListTitle,
    note,
  }: {
    client: GoogleTasksClient;
    taskListTitle: string;
    note: TFile;
  }): Promise<GoogleTaskList | undefined> {
    const title = taskListTitle.trim();
    if (title === "") return client.getTaskList(DEFAULT_TASK_LIST_ID);
    const taskLists = await client.listTaskLists();
    const taskList =
      taskLists.find((list) => list.title === title) ??
      taskLists.find(
        (list) => list.title.toLowerCase() === title.toLowerCase(),
      );
    if (!taskList) {
      new Notice(
        `${note.basename}: there's no Google task list named ${title}.`,
      );
    }
    return taskList;
  }

  /**
   * The task id of the note `parent` links to, `undefined` for no parent, or
   * `null` when the link isn't a synced task in the same list; then the task
   * keeps its current parent.
   */
  private parentTaskIdForNote({
    note,
    values,
    taskListId,
  }: {
    note: TFile;
    values: TaskNoteSyncedValues;
    taskListId: string;
  }): string | undefined | null {
    if (values.parent.trim() === "") return undefined;
    const linkPath = wikilinkPath(values.parent);
    const parentNote = linkPath
      ? this.app.metadataCache.getFirstLinkpathDest(linkPath, note.path)
      : null;
    const parent = parseTaskNote(
      parentNote
        ? this.app.metadataCache.getFileCache(parentNote)?.frontmatter
        : undefined,
    );
    if (parent.googleTaskId && parent.googleTaskListId === taskListId) {
      return parent.googleTaskId;
    }
    new Notice(
      `${note.basename}: parent has to link to a synced task in the same list.`,
    );
    return null;
  }

  /** New notes can have any name; once synced, the file name is the task id. */
  private async renameToTaskId(note: TFile, task: GoogleTask): Promise<void> {
    const basename = taskNoteBasename(task.id);
    if (note.basename === basename) return;
    const path = this.taskNoteWriter.availableNotePath({
      folder: note.parent?.path ?? "",
      basename,
    });
    await this.app.fileManager.renameFile(note, path);
  }
}
