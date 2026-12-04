import {
  type App,
  Notice,
  normalizePath,
  stringifyYaml,
  TFile,
  TFolder,
} from "obsidian";
import type { GoogleTask, GoogleTaskList } from "./google-tasks-client.ts";
import type { GoogleTasksSettings } from "./google-tasks-settings.ts";
import type { TaskNotesByGoogleTaskId } from "./task-note-index.ts";
import {
  isSyncedWithGoogle,
  newTaskNoteBasename,
  newTaskNoteContent,
  newTaskNoteProperties,
  parentsFirst,
  presentProperties,
  parseTaskNote,
  TASK_NOTE_PROPERTY,
  type TaskNoteFrontmatter,
  taskNoteBasename,
  taskNoteFrontmatter,
  parseSyncedValuesFromNote,
  syncedValuesHash,
} from "./task-note.ts";

/**
 * Creates, updates and deletes task notes from Google. Local edits that are
 * newer than the Google change are kept, for the push to send.
 */
export class TaskNoteWriter {
  private readonly app: App;
  private readonly settings: GoogleTasksSettings;
  /** Notes Oogle trashed itself, so deleting them doesn't delete their task. */
  private readonly notePathsTrashedByOogle = new Set<string>();

  constructor(app: App, { settings }: { settings: GoogleTasksSettings }) {
    this.app = app;
    this.settings = settings;
  }

  public async writeTaskNotes({
    tasks,
    taskList,
    accountEmail,
    taskNotesByGoogleTaskId,
  }: {
    tasks: readonly GoogleTask[];
    taskList: GoogleTaskList;
    accountEmail: string;
    /** Updated with notes this call creates. */
    taskNotesByGoogleTaskId: TaskNotesByGoogleTaskId;
  }): Promise<void> {
    for (const task of parentsFirst(tasks)) {
      const existingNote = taskNotesByGoogleTaskId.get(task.id);
      if (task.deleted) {
        if (existingNote) await this.applyTaskDeletedInGoogle(existingNote);
      } else if (existingNote) {
        await this.updateTaskNote({
          note: existingNote,
          task,
          taskList,
          accountEmail,
          taskNotesByGoogleTaskId,
        });
      } else {
        const note = await this.createTaskNote({
          task,
          taskList,
          accountEmail,
          taskNotesByGoogleTaskId,
        });
        taskNotesByGoogleTaskId.set(task.id, note);
      }
    }
  }

  /**
   * Trashes the note or keeps it marked `deleted`, as the user chose. Either
   * way it stops syncing.
   */
  public async applyTaskDeletedInGoogle(note: TFile): Promise<void> {
    const frontmatter: Record<string, unknown> | undefined =
      this.app.metadataCache.getFileCache(note)?.frontmatter;
    if (!isSyncedWithGoogle(frontmatter)) return;
    if (this.settings.tasksWhenDeletedInGoogle === "trash-note") {
      await this.trashNote(note);
      return;
    }
    await this.app.fileManager.processFrontMatter(
      note,
      (stored: Record<string, unknown>) => {
        stored[TASK_NOTE_PROPERTY.deleted] = true;
        stored[TASK_NOTE_PROPERTY.pushToGoogle] = false;
      },
    );
  }

  /** Extra notes of the same task, see `findTaskNotesByGoogleTaskId`. */
  public async trashDuplicateNotes(
    duplicateNotes: readonly TFile[],
  ): Promise<void> {
    for (const note of duplicateNotes) {
      await this.trashNote(note);
    }
  }

  /** True once per note Oogle trashed, for the deletion it causes. */
  public takeTrashedByOogle(notePath: string): boolean {
    return this.notePathsTrashedByOogle.delete(notePath);
  }

  /**
   * Writes Oogle's properties of `task` into a note, keeping the user's
   * other properties. Also used after creating a task from a note.
   */
  public async writeTaskProperties({
    note,
    task,
    taskList,
    accountEmail,
    parentWikilink,
  }: {
    note: TFile;
    task: GoogleTask;
    taskList: GoogleTaskList;
    accountEmail: string;
    parentWikilink: string | undefined;
  }): Promise<void> {
    const frontmatter = taskNoteFrontmatter({
      task,
      taskList,
      accountEmail,
      parentWikilink,
    });
    await this.app.fileManager.processFrontMatter(
      note,
      (stored: Record<string, unknown>) => writeProperties(stored, frontmatter),
    );
  }

  /** `[[...]]` link from a note to its parent task's note. */
  public parentWikilink({
    parentTaskId,
    sourcePath,
    taskNotesByGoogleTaskId,
  }: {
    parentTaskId: string | undefined;
    sourcePath: string;
    taskNotesByGoogleTaskId: TaskNotesByGoogleTaskId;
  }): string | undefined {
    const parentNote = parentTaskId
      ? taskNotesByGoogleTaskId.get(parentTaskId)
      : undefined;
    if (!parentNote) return undefined;
    return `[[${this.app.metadataCache.fileToLinktext(parentNote, sourcePath)}]]`;
  }

  /** `id.md` in the folder, else `id 2.md` if that name is taken. */
  public availableNotePath({
    folder,
    basename,
  }: {
    folder: string;
    basename: string;
  }): string {
    for (let suffix = 1; ; suffix++) {
      const name = suffix === 1 ? basename : `${basename} ${suffix}`;
      const path = normalizePath(
        folder && folder !== "/" ? `${folder}/${name}.md` : `${name}.md`,
      );
      if (!this.app.vault.getAbstractFileByPath(path)) {
        return path;
      }
    }
  }

  /** Trashes a task note without the deletion reaching Google again. */
  public async trashNote(note: TFile): Promise<void> {
    this.notePathsTrashedByOogle.add(note.path);
    await this.app.fileManager.trashFile(note);
  }

  /**
   * A task note for a task not in Google yet, e.g. created from the calendar.
   * The push creates the Google task and renames the note to its id.
   */
  public async createNewTaskNote(task: NewTaskNote): Promise<TFile> {
    const folder = normalizePath(this.settings.tasksNotesFolder);
    await this.createFolderIfMissing(folder);
    const path = this.availableNotePath({
      folder,
      basename: newTaskNoteBasename(task.title),
    });
    return this.app.vault.create(
      path,
      newTaskNoteContent(stringifyYaml(newTaskNoteProperties(task))),
    );
  }

  private async createTaskNote({
    task,
    taskList,
    accountEmail,
    taskNotesByGoogleTaskId,
  }: {
    task: GoogleTask;
    taskList: GoogleTaskList;
    accountEmail: string;
    taskNotesByGoogleTaskId: TaskNotesByGoogleTaskId;
  }): Promise<TFile> {
    const folder = normalizePath(this.settings.tasksNotesFolder);
    await this.createFolderIfMissing(folder);
    const path = this.availableNotePath({
      folder,
      basename: taskNoteBasename(task.id),
    });
    const frontmatter = taskNoteFrontmatter({
      task,
      taskList,
      accountEmail,
      parentWikilink: this.parentWikilink({
        parentTaskId: task.parent,
        sourcePath: path,
        taskNotesByGoogleTaskId,
      }),
    });
    return this.app.vault.create(
      path,
      newTaskNoteContent(stringifyYaml(presentProperties(frontmatter))),
    );
  }

  private async updateTaskNote({
    note,
    task,
    taskList,
    accountEmail,
    taskNotesByGoogleTaskId,
  }: {
    note: TFile;
    task: GoogleTask;
    taskList: GoogleTaskList;
    accountEmail: string;
    taskNotesByGoogleTaskId: TaskNotesByGoogleTaskId;
  }): Promise<void> {
    const current: Record<string, unknown> | undefined =
      this.app.metadataCache.getFileCache(note)?.frontmatter;
    if (!isSyncedWithGoogle(current)) return;
    if (current?.[TASK_NOTE_PROPERTY.googleUpdated] === task.updated) return;

    if (hasUnpushedEdits(current)) {
      if (note.stat.mtime > Date.parse(task.updated)) return;
      new Notice(
        `${parseTaskNoteTitle(note, current)} changed in Google and in Obsidian. Kept the Google version.`,
      );
    }

    await this.writeTaskProperties({
      note,
      task,
      taskList,
      accountEmail,
      parentWikilink: this.parentWikilink({
        parentTaskId: task.parent,
        sourcePath: note.path,
        taskNotesByGoogleTaskId,
      }),
    });
  }

  private async createFolderIfMissing(folder: string): Promise<void> {
    if (folder === "" || folder === "/") return;
    let path = "";
    for (const segment of folder.split("/")) {
      path = path ? `${path}/${segment}` : segment;
      const existing = this.app.vault.getAbstractFileByPath(path);
      if (existing instanceof TFolder) continue;
      if (existing instanceof TFile) {
        throw new Error(`Can't create folder ${path}, a file has that name.`);
      }
      await this.app.vault.createFolder(path);
    }
  }
}

/** A task to create from outside Google. */
export interface NewTaskNote {
  title: string;
  description: string;
  /** `YYYY-MM-DD`, or `null` for no date. */
  due: string | null;
  accountEmail: string;
  taskListTitle: string;
}

/** The task title for notices, since the file name is an id. */
export function parseTaskNoteTitle(
  note: TFile,
  frontmatter: Record<string, unknown> | undefined,
): string {
  return parseTaskNote(frontmatter).title || note.basename;
}

/** Synced values changed since the last pull or push. */
function hasUnpushedEdits(
  frontmatter: Record<string, unknown> | undefined,
): boolean {
  return (
    syncedValuesHash(parseSyncedValuesFromNote(frontmatter)) !==
    frontmatter?.[TASK_NOTE_PROPERTY.googleSyncedHash]
  );
}

/** `undefined` removes a property, anything else sets it. */
function writeProperties(
  stored: Record<string, unknown>,
  frontmatter: Partial<TaskNoteFrontmatter>,
): void {
  for (const [key, value] of Object.entries(frontmatter)) {
    if (value === undefined) Reflect.deleteProperty(stored, key);
    else stored[key] = value;
  }
}
