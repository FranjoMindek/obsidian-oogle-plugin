import type { TFile } from "obsidian";
import type OoglePlugin from "../../main.ts";
import { debouncePerKey } from "../../shared/debounce-per-key.ts";
import { GoogleTasksSync } from "./google-tasks-sync.ts";
import { deleteGoogleTaskOfDeletedNote } from "./task-note-deletions.ts";
import { TaskNotePusher } from "./task-note-pusher.ts";
import { TaskNoteWriter } from "./task-note-writer.ts";

export function setupGoogleTasks(plugin: OoglePlugin): GoogleTasksSync {
  const taskNoteWriter = new TaskNoteWriter(plugin.app, {
    settings: plugin.settings,
  });
  const googleTasksSync = new GoogleTasksSync(plugin.app, {
    settings: plugin.settings,
    googleAccountManager: plugin.googleAccountManager,
    taskNoteWriter,
  });

  pushTaskNotesWhenEdited(plugin, taskNoteWriter);
  deleteGoogleTasksOfDeletedNotes(plugin, taskNoteWriter);

  plugin.app.workspace.onLayoutReady(() => {
    void googleTasksSync.syncAllAccounts({ trigger: "automatic" });
    plugin.registerInterval(
      window.setInterval(
        () => googleTasksSync.syncIfIntervalPassed(),
        INTERVAL_CHECK_MS,
      ),
    );
  });

  plugin.addCommand({
    id: "sync-google-tasks",
    name: "Sync Google Tasks now",
    callback: () => void googleTasksSync.syncAllAccounts({ trigger: "manual" }),
  });
  plugin.addCommand({
    id: "redownload-google-tasks",
    name: "Download all Google Tasks again",
    callback: () => void googleTasksSync.redownloadAllTasks(),
  });

  return googleTasksSync;
}

/**
 * Pushes a task note once it has been quiet for a moment, since Obsidian
 * saves while the user types. New notes with `oogle-push-to-google: true`
 * become new Google tasks the same way.
 */
function pushTaskNotesWhenEdited(
  plugin: OoglePlugin,
  taskNoteWriter: TaskNoteWriter,
): void {
  const pusher = new TaskNotePusher(plugin.app, {
    settings: plugin.settings,
    googleAccountManager: plugin.googleAccountManager,
    taskNoteWriter,
  });
  const pushSoon = debouncePerKey<TFile>({
    callback: (note) => void pusher.pushIfChanged(note),
    waitMs: PUSH_AFTER_QUIET_MS,
  });
  plugin.registerEvent(
    plugin.app.metadataCache.on("changed", (file) => pushSoon.call(file)),
  );
  plugin.register(() => pushSoon.cancelAll());
}

/** Deleting a task note can delete its Google task, see the setting. */
function deleteGoogleTasksOfDeletedNotes(
  plugin: OoglePlugin,
  taskNoteWriter: TaskNoteWriter,
): void {
  plugin.registerEvent(
    plugin.app.metadataCache.on("deleted", (note, previousCache) => {
      void deleteGoogleTaskOfDeletedNote({
        app: plugin.app,
        settings: plugin.settings,
        googleAccountManager: plugin.googleAccountManager,
        taskNoteWriter,
        deletedNotePath: note.path,
        deletedNoteFrontmatter: previousCache?.frontmatter,
      });
    }),
  );
}

const PUSH_AFTER_QUIET_MS = 3 * 1_000;

/** The sync interval setting can change anytime, so check it every minute. */
const INTERVAL_CHECK_MS = 60 * 1_000;
