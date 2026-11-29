import {
  type App,
  normalizePath,
  stringifyYaml,
  TFile,
  TFolder,
} from "obsidian";
import type { GoogleTask, GoogleTaskList } from "./google-tasks-client.ts";
import type { GoogleTasksSettings } from "./google-tasks-settings.ts";
import {
  newTaskNoteContent,
  parentsFirst,
  isSyncedWithGoogle,
  presentProperties,
  replaceNoteBody,
  TASK_NOTE_PROPERTY,
  taskNoteBasename,
  taskNoteBody,
  taskNoteFolder,
  taskNoteFrontmatter,
} from "./task-note.ts";

/** Task notes in the vault, by `google-task-id`. */
export type TaskNotesByGoogleTaskId = Map<string, TFile>;

export function findTaskNotesByGoogleTaskId(app: App): TaskNotesByGoogleTaskId {
  const notes: TaskNotesByGoogleTaskId = new Map();
  for (const file of app.vault.getMarkdownFiles()) {
    const taskId: unknown =
      app.metadataCache.getFileCache(file)?.frontmatter?.[
        TASK_NOTE_PROPERTY.googleTaskId
      ];
    if (typeof taskId === "string") notes.set(taskId, file);
  }
  return notes;
}

/** Creates and updates task notes from Google. Google wins over local edits. */
export class TaskNoteWriter {
  private readonly app: App;
  private readonly settings: GoogleTasksSettings;

  constructor(app: App, { settings }: { settings: GoogleTasksSettings }) {
    this.app = app;
    this.settings = settings;
  }

  /** Deleted tasks are skipped for now. */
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
    for (const task of parentsFirst(tasks.filter((task) => !task.deleted))) {
      const existingNote = taskNotesByGoogleTaskId.get(task.id);
      if (existingNote) {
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
    const folder = normalizePath(
      taskNoteFolder({
        notesFolder: this.settings.tasksNotesFolder,
        subfolders: this.settings.tasksNoteSubfolders,
        accountEmail,
        taskListTitle: taskList.title,
      }),
    );
    await this.createFolderIfMissing(folder);
    const path = this.availableNotePath({
      folder,
      basename: taskNoteBasename(task.title),
    });
    const frontmatter = taskNoteFrontmatter({
      task,
      taskList,
      accountEmail,
      parentWikilink: this.parentWikilink({
        task,
        sourcePath: path,
        taskNotesByGoogleTaskId,
      }),
    });
    return this.app.vault.create(
      path,
      newTaskNoteContent({
        frontmatterYaml: stringifyYaml(presentProperties(frontmatter)),
        body: taskNoteBody(task),
      }),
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

    if (current?.[TASK_NOTE_PROPERTY.title] !== task.title) {
      await this.renameToTitle(note, task.title);
    }

    const frontmatter = taskNoteFrontmatter({
      task,
      taskList,
      accountEmail,
      parentWikilink: this.parentWikilink({
        task,
        sourcePath: note.path,
        taskNotesByGoogleTaskId,
      }),
    });
    await this.app.fileManager.processFrontMatter(
      note,
      (stored: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(frontmatter)) {
          if (value === undefined) delete stored[key];
          else stored[key] = value;
        }
      },
    );
    await this.app.vault.process(note, (content) =>
      replaceNoteBody(content, taskNoteBody(task)),
    );
  }

  /** Keeps the note in its folder. `renameFile` updates links to it. */
  private async renameToTitle(note: TFile, title: string): Promise<void> {
    const folder = note.parent?.path ?? "";
    const path = this.availableNotePath({
      folder,
      basename: taskNoteBasename(title),
      currentPath: note.path,
    });
    if (path !== note.path) await this.app.fileManager.renameFile(note, path);
  }

  private parentWikilink({
    task,
    sourcePath,
    taskNotesByGoogleTaskId,
  }: {
    task: GoogleTask;
    sourcePath: string;
    taskNotesByGoogleTaskId: TaskNotesByGoogleTaskId;
  }): string | undefined {
    const parentNote = task.parent
      ? taskNotesByGoogleTaskId.get(task.parent)
      : undefined;
    if (!parentNote) return undefined;
    return `[[${this.app.metadataCache.fileToLinktext(parentNote, sourcePath)}]]`;
  }

  /** `Title.md`, else `Title 2.md`, `Title 3.md`, ... */
  private availableNotePath({
    folder,
    basename,
    currentPath,
  }: {
    folder: string;
    basename: string;
    /** A note may keep its own path. */
    currentPath?: string;
  }): string {
    for (let suffix = 1; ; suffix++) {
      const name = suffix === 1 ? basename : `${basename} ${suffix}`;
      const path = normalizePath(
        folder ? `${folder}/${name}.md` : `${name}.md`,
      );
      if (path === currentPath || !this.app.vault.getAbstractFileByPath(path)) {
        return path;
      }
    }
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
