import { Plugin } from "obsidian";
import type { GoogleAccountManager } from "./google/accounts/google-account-manager.ts";
import { setupGoogleAccounts } from "./google/accounts/register-google-accounts.ts";
import { OogleSettingTab } from "./settings-tab.ts";
import { type OogleSettings, parseSettings } from "./settings.ts";

export default class OoglePlugin extends Plugin {
  declare settings: OogleSettings;
  declare googleAccountManager: GoogleAccountManager;

  override async onload(): Promise<void> {
    this.settings = parseSettings(await this.loadData());
    this.googleAccountManager = setupGoogleAccounts(this);
    this.addSettingTab(new OogleSettingTab(this.app, this));
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
