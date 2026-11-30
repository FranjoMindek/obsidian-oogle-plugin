import type { App, TFile } from "obsidian";
import { parseTaskNote } from "./task-note.ts";

/** Task notes in the vault, by `google-task-id`. */
export type TaskNotesByGoogleTaskId = Map<string, TFile>;

/**
 * Finds task notes by `google-task-id`. When several notes have the same id,
 * which happens when two devices pulled the same task before vault sync
 * caught up, the oldest is kept and the rest are returned as duplicates.
 */
export function findTaskNotesByGoogleTaskId(app: App): {
  taskNotesByGoogleTaskId: TaskNotesByGoogleTaskId;
  duplicateNotes: TFile[];
} {
  const taskNotesByGoogleTaskId: TaskNotesByGoogleTaskId = new Map();
  const duplicateNotes: TFile[] = [];
  for (const note of app.vault.getMarkdownFiles()) {
    const taskId = parseGoogleTaskIdOfNote(app, note);
    if (taskId === undefined) continue;
    const kept = taskNotesByGoogleTaskId.get(taskId);
    if (!kept) {
      taskNotesByGoogleTaskId.set(taskId, note);
    } else if (note.stat.ctime < kept.stat.ctime) {
      duplicateNotes.push(kept);
      taskNotesByGoogleTaskId.set(taskId, note);
    } else {
      duplicateNotes.push(note);
    }
  }
  return { taskNotesByGoogleTaskId, duplicateNotes };
}

export function parseGoogleTaskIdOfNote(
  app: App,
  note: TFile,
): string | undefined {
  return parseTaskNote(app.metadataCache.getFileCache(note)?.frontmatter)
    .googleTaskId;
}
