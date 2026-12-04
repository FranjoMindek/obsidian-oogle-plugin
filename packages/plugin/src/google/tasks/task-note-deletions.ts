import { type App, Notice } from "obsidian";
import type { GoogleAccountManager } from "../accounts/google-account-manager.ts";
import {
  googleTasksClientForAccount,
  tasksAccountForNote,
} from "./google-tasks-accounts.ts";
import type { GoogleTasksSettings } from "./google-tasks-settings.ts";
import { findTaskNotesByGoogleTaskId } from "./task-note-index.ts";
import { parseTaskNote } from "./task-note.ts";
import type { TaskNoteWriter } from "./task-note-writer.ts";
import { reportFailure } from "../../obsidian/report-failure.ts";

/**
 * Deletes the Google task of a task note deleted in Obsidian, when the user
 * chose that. Skipped for notes Oogle trashed itself, and while another note
 * still has the same task, e.g. on a device that received a trashed
 * duplicate through vault sync.
 */
export async function deleteGoogleTaskOfDeletedNote({
  app,
  settings,
  googleAccountManager,
  taskNoteWriter,
  deletedNotePath,
  deletedNoteFrontmatter,
}: {
  app: App;
  settings: GoogleTasksSettings;
  googleAccountManager: GoogleAccountManager;
  taskNoteWriter: TaskNoteWriter;
  deletedNotePath: string;
  /** From the metadata cache entry the note had before deletion. */
  deletedNoteFrontmatter: Record<string, unknown> | undefined;
}): Promise<void> {
  if (taskNoteWriter.takeTrashedByOogle(deletedNotePath)) return;
  if (!settings.tasksSyncEnabled) return;
  if (settings.tasksWhenNoteDeleted !== "delete-task") return;
  const deletedNote = parseTaskNote(deletedNoteFrontmatter);
  const { googleTaskId: taskId, googleTaskListId: taskListId } = deletedNote;
  if (!deletedNote.pushToGoogle || !taskId || !taskListId) return;
  if (findTaskNotesByGoogleTaskId(app).taskNotesByGoogleTaskId.has(taskId)) {
    return;
  }

  const title = deletedNote.title || "The task";
  const account = tasksAccountForNote({
    googleAccountManager,
    settings,
    accountEmail: deletedNote.accountEmail,
  });
  if (!account) {
    new Notice(
      `Couldn't delete ${title} in Google Tasks: its account has no Tasks access on this device.`,
    );
    return;
  }
  try {
    await googleTasksClientForAccount({
      googleAccountManager,
      account,
    }).deleteTask({ taskListId, taskId });
    new Notice(`Deleted ${title} in Google Tasks.`);
  } catch (error) {
    reportFailure(error, {
      action: `deleting Google task ${taskId}`,
      notice: `Couldn't delete ${title} in Google Tasks.`,
    });
  }
}
