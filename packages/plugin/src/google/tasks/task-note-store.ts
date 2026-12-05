import { normalizePath } from "obsidian";
import type { GoogleTask, GoogleTaskList } from "./google-tasks-client.ts";
import type { GoogleTasksSettings } from "./google-tasks-settings.ts";
import {
  isSyncedWithGoogle,
  newTaskNoteBasename,
  newTaskNoteProperties,
  notePathBasename,
  notePathFolder,
  parseTaskNote,
  presentProperties,
  TASK_NOTE_PROPERTY,
  type TaskNoteFrontmatter,
  taskNoteBasename,
  taskNoteFrontmatter,
  wikilinkPath,
} from "./task-note.ts";
import type {
  NewTaskNote,
  TaskNoteRecord,
  TaskNoteVault,
} from "./task-note-sync.ts";

/** Task note paths, by `google-task-id`. */
export type NotePathsByTaskId = Map<string, string>;

/**
 * Task notes in the vault, for the pull and the push of `TaskNoteSync`.
 * Remembers what Oogle did to notes that the vault may not show yet.
 */
export class TaskNoteStore {
  private readonly vault: TaskNoteVault;
  private readonly settings: GoogleTasksSettings;
  /** Notes Oogle trashed itself, so deleting them doesn't delete their task. */
  private readonly pathsTrashedByOogle = new Set<string>();
  /**
   * Tasks created for notes whose frontmatter may not show the new id yet, so
   * a quick second push doesn't create the task again.
   */
  private readonly createdTaskIdsByPath = new Map<string, string>();

  constructor({
    vault,
    settings,
  }: {
    vault: TaskNoteVault;
    settings: GoogleTasksSettings;
  }) {
    this.vault = vault;
    this.settings = settings;
  }

  public noteAt(path: string): TaskNoteRecord | undefined {
    return this.vault.noteAt(path);
  }

  /**
   * Task notes by `google-task-id`. When several notes have the same id,
   * which happens when two devices pulled the same task before vault sync
   * caught up, the oldest is kept and the rest are duplicates.
   */
  public notesByGoogleTaskId(): {
    notePathsByTaskId: NotePathsByTaskId;
    duplicatePaths: string[];
  } {
    const keptByTaskId = new Map<string, TaskNoteRecord>();
    const duplicatePaths: string[] = [];
    for (const note of this.vault.notes) {
      const taskId = parseTaskNote(note.frontmatter).googleTaskId;
      if (taskId === undefined) continue;
      const kept = keptByTaskId.get(taskId);
      if (!kept) {
        keptByTaskId.set(taskId, note);
      } else if (note.ctime < kept.ctime) {
        duplicatePaths.push(kept.path);
        keptByTaskId.set(taskId, note);
      } else {
        duplicatePaths.push(note.path);
      }
    }
    return {
      notePathsByTaskId: new Map(
        [...keptByTaskId].map(([taskId, note]) => [taskId, note.path]),
      ),
      duplicatePaths,
    };
  }

  /** A note for a task pulled from Google. Returns its path. */
  public async createPulledNote({
    task,
    taskList,
    accountEmail,
    notePathsByTaskId,
  }: {
    task: GoogleTask;
    taskList: GoogleTaskList;
    accountEmail: string;
    notePathsByTaskId: NotePathsByTaskId;
  }): Promise<string> {
    const folder = await this.ensureNotesFolder();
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
        notePathsByTaskId,
      }),
    });
    await this.vault.createNote(path, presentProperties(frontmatter));
    return path;
  }

  /**
   * A task note for a task not in Google yet. The push creates the Google
   * task and renames the note to its id. Returns its path.
   */
  public async createNewNote(task: NewTaskNote): Promise<string> {
    const folder = await this.ensureNotesFolder();
    const path = this.availableNotePath({
      folder,
      basename: newTaskNoteBasename(task.title),
    });
    await this.vault.createNote(path, newTaskNoteProperties(task));
    return path;
  }

  /**
   * Writes Oogle's properties of `task` into a note, keeping the user's
   * other properties.
   */
  public async writeTaskProperties({
    path,
    task,
    taskList,
    accountEmail,
    parentWikilink,
  }: {
    path: string;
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
    await this.vault.processFrontmatter(path, (stored) =>
      writeProperties(stored, frontmatter),
    );
  }

  /** `[[...]]` link from a note to its parent task's note. */
  public parentWikilink({
    parentTaskId,
    sourcePath,
    notePathsByTaskId,
  }: {
    parentTaskId: string | undefined;
    sourcePath: string;
    notePathsByTaskId: NotePathsByTaskId;
  }): string | undefined {
    const parentPath = parentTaskId
      ? notePathsByTaskId.get(parentTaskId)
      : undefined;
    if (!parentPath) return undefined;
    return `[[${this.vault.linkText(parentPath, sourcePath)}]]`;
  }

  /** The note a `[[...]]` property links to, if it exists. */
  public linkedNote(
    wikilink: string,
    sourcePath: string,
  ): TaskNoteRecord | undefined {
    const linkPath = wikilinkPath(wikilink);
    const path = linkPath
      ? this.vault.resolveLink(linkPath, sourcePath)
      : undefined;
    return path ? this.vault.noteAt(path) : undefined;
  }

  /**
   * Trashes the note or keeps it marked `deleted`, as the user chose. Either
   * way it stops syncing.
   */
  public async applyTaskDeletedInGoogle(path: string): Promise<void> {
    if (!isSyncedWithGoogle(this.vault.noteAt(path)?.frontmatter)) return;
    if (this.settings.tasksWhenDeletedInGoogle === "trash-note") {
      await this.trashNote(path);
      return;
    }
    await this.vault.processFrontmatter(path, (stored) => {
      stored[TASK_NOTE_PROPERTY.deleted] = true;
      stored[TASK_NOTE_PROPERTY.pushToGoogle] = false;
    });
  }

  /** Trashes a task note without the deletion reaching Google. */
  public async trashNote(path: string): Promise<void> {
    this.pathsTrashedByOogle.add(path);
    await this.vault.trashNote(path);
  }

  /** True once per note Oogle trashed, for the deletion it causes. */
  public takeTrashedByOogle(path: string): boolean {
    return this.pathsTrashedByOogle.delete(path);
  }

  /** The task Oogle created for a note whose frontmatter may lag behind. */
  public hasCreatedTask(path: string): boolean {
    return this.createdTaskIdsByPath.has(path);
  }

  public rememberCreatedTask(path: string, taskId: string): void {
    this.createdTaskIdsByPath.set(path, taskId);
  }

  /** Once the frontmatter shows the task id. */
  public forgetCreatedTask(path: string): void {
    this.createdTaskIdsByPath.delete(path);
  }

  /** New notes can have any name; once synced, the file name is the task id. */
  public async renameToTaskId(path: string, taskId: string): Promise<void> {
    const basename = taskNoteBasename(taskId);
    if (notePathBasename(path) === basename) return;
    const newPath = this.availableNotePath({
      folder: notePathFolder(path),
      basename,
    });
    await this.vault.renameNote(path, newPath);
    const createdTaskId = this.createdTaskIdsByPath.get(path);
    if (createdTaskId !== undefined) {
      this.createdTaskIdsByPath.delete(path);
      this.createdTaskIdsByPath.set(newPath, createdTaskId);
    }
  }

  private async ensureNotesFolder(): Promise<string> {
    const folder = normalizePath(this.settings.tasksNotesFolder);
    if (folder !== "/") await this.vault.ensureFolder(folder);
    return folder;
  }

  /** `id.md` in the folder, else `id 2.md` if that name is taken. */
  private availableNotePath({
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
      if (!this.vault.noteAt(path)) return path;
    }
  }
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
