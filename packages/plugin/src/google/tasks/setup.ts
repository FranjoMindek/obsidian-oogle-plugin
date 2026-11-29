import type OoglePlugin from "../../main.ts";
import { GoogleTasksSync } from "./google-tasks-sync.ts";

export function setupGoogleTasks(plugin: OoglePlugin): GoogleTasksSync {
  const googleTasksSync = new GoogleTasksSync(plugin.app, {
    settings: plugin.settings,
    googleAccountManager: plugin.googleAccountManager,
  });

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

/** The sync interval setting can change anytime, so check it every minute. */
const INTERVAL_CHECK_MS = 60_000;
