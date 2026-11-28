import {
  type App,
  PluginSettingTab,
  type SettingDefinitionItem,
} from "obsidian";
import { accountSettingDefinitions } from "./google/accounts/account-setting-definitions.ts";
import type OoglePlugin from "./main.ts";

export class OogleSettingTab extends PluginSettingTab {
  private readonly plugin: OoglePlugin;

  constructor(app: App, plugin: OoglePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    return [accountSettingDefinitions(this.plugin.settings.accounts)];
  }
}
