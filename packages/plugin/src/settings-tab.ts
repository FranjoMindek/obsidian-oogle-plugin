import {
  type App,
  PluginSettingTab,
  type SettingDefinitionItem,
} from "obsidian";
import { googleAccountsSettings } from "./google/accounts/settings/index.ts";
import { googleTasksSettings } from "./google/tasks/settings/index.ts";
import type OoglePlugin from "./main.ts";

export class OogleSettingTab extends PluginSettingTab {
  private readonly plugin: OoglePlugin;

  constructor(app: App, plugin: OoglePlugin) {
    super(app, plugin);
    this.plugin = plugin;
    plugin.register(
      plugin.googleAccountManager.onAccountsChanged(() => this.update()),
    );
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      ...googleAccountsSettings(this.app, {
        googleAccountManager: this.plugin.googleAccountManager,
      }),
      googleTasksSettings({
        googleTasksSync: this.plugin.googleTasksSync,
        googleAccountManager: this.plugin.googleAccountManager,
      }),
    ];
  }

  override async setControlValue(key: string, value: unknown): Promise<void> {
    await super.setControlValue(key, value);
    this.plugin.googleTasksSync.onSettingsChanged();
  }
}
