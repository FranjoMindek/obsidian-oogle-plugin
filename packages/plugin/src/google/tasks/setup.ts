import type OoglePlugin from "../../main.ts";
import { obsidianTaskNoteVault } from "../../obsidian/obsidian-task-note-vault.ts";
import { debouncePerKey } from "../../shared/debounce-per-key.ts";
import { TaskNoteSync } from "./task-note-sync.ts";

/**
 * Feeds task note sync Obsidian's events: note edits and deletions, the
 * passing minutes, and the Tasks commands.
 */
export function setupGoogleTasks(plugin: OoglePlugin): TaskNoteSync {
  const { app } = plugin;
  const taskNoteSync = new TaskNoteSync({
    vault: obsidianTaskNoteVault(app),
    deviceStorage: app,
    settings: plugin.settings,
    accountsWithTasksAccess: () =>
      plugin.googleAccountManager.accountsWithAccessTo("tasks"),
  });

  // Obsidian saves while the user types, so push once a note is quiet.
  const noteChangedSoon = debouncePerKey<string>({
    callback: (path) => void taskNoteSync.handleNoteChanged(path),
    waitMs: PUSH_AFTER_QUIET_MS,
  });
  plugin.registerEvent(
    app.metadataCache.on("changed", (file) => noteChangedSoon.call(file.path)),
  );
  plugin.register(() => noteChangedSoon.cancelAll());
  plugin.registerEvent(
    app.metadataCache.on("deleted", (file, previousCache) => {
      void taskNoteSync.handleNoteDeleted(
        file.path,
        previousCache?.frontmatter,
      );
    }),
  );

  app.workspace.onLayoutReady(() => {
    void taskNoteSync.syncNow();
    plugin.registerInterval(
      window.setInterval(
        () => taskNoteSync.syncIfIntervalPassed(),
        INTERVAL_CHECK_MS,
      ),
    );
  });

  plugin.addCommand({
    id: "sync-google-tasks",
    name: "Sync Google Tasks now",
    callback: () => void taskNoteSync.syncNow({ manual: true }),
  });
  plugin.addCommand({
    id: "redownload-google-tasks",
    name: "Download all Google Tasks again",
    callback: () => void taskNoteSync.redownloadAllTasks(),
  });

  return taskNoteSync;
}

const PUSH_AFTER_QUIET_MS = 3 * 1_000;

/** The sync interval setting can change anytime, so check it every minute. */
const INTERVAL_CHECK_MS = 60 * 1_000;
