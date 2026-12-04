import { TFile } from "obsidian";
import type { TaskItem } from "../../../tasks/task-items.ts";
import { TASK_NOTE_PROPERTY } from "../../../tasks/task-note.ts";
import type {
  CalendarViewActions,
  TaskChanges,
} from "../calendar-view-context.ts";
import type { CalendarModelDeps } from "./calendar-state.ts";

/**
 * Editing tasks: changes land in the task note's frontmatter, and the push
 * sends them to Google.
 */
export function createTaskActions({ app }: CalendarModelDeps) {
  const updateTask = async (task: TaskItem, changes: TaskChanges) => {
    const note = app.vault.getAbstractFileByPath(task.notePath);
    if (!(note instanceof TFile)) return;
    await app.fileManager.processFrontMatter(
      note,
      (frontmatter: Record<string, unknown>) => {
        if (changes.title !== undefined) {
          frontmatter[TASK_NOTE_PROPERTY.title] = changes.title;
        }
        if (changes.description !== undefined) {
          frontmatter[TASK_NOTE_PROPERTY.description] = changes.description;
        }
        if (changes.completed !== undefined) {
          frontmatter[TASK_NOTE_PROPERTY.completed] = changes.completed;
        }
        if (changes.due !== undefined) {
          frontmatter[TASK_NOTE_PROPERTY.due] = changes.due;
        }
      },
    );
  };

  return {
    updateTask: (task, changes) => void updateTask(task, changes),
    openNote: (task) =>
      void app.workspace.openLinkText(task.notePath, "", "tab"),
  } satisfies Partial<CalendarViewActions>;
}
