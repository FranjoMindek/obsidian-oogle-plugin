import { Plugin } from "obsidian";
import type { GoogleAccountManager } from "./google/accounts/google-account-manager.ts";
import { setupGoogleAccountManager } from "./google/accounts/setup.ts";
import { setupGoogleCalendar } from "./google/calendar/setup.ts";
import { setupGoogleTasks } from "./google/tasks/setup.ts";
import type { TaskNoteSync } from "./google/tasks/task-note-sync.ts";
import { OogleSettingTab } from "./settings-tab.ts";
import { type OogleSettings, parseSettings } from "./settings.ts";

export default class OoglePlugin extends Plugin {
  declare settings: OogleSettings;
  declare googleAccountManager: GoogleAccountManager;
  declare taskNoteSync: TaskNoteSync;

  override async onload(): Promise<void> {
    this.settings = parseSettings(await this.loadData());
    this.googleAccountManager = setupGoogleAccountManager(this);
    this.taskNoteSync = setupGoogleTasks(this);
    setupGoogleCalendar(this);
    this.addSettingTab(new OogleSettingTab(this.app, this));
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
