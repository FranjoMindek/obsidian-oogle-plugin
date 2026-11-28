import { Plugin } from "obsidian";
import { type OogleSettings, parseSettings } from "./settings.ts";
import { OogleSettingTab } from "./settings-tab.ts";

export default class OoglePlugin extends Plugin {
  declare settings: OogleSettings;

  override async onload(): Promise<void> {
    this.settings = parseSettings(await this.loadData());
    this.addSettingTab(new OogleSettingTab(this.app, this));
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
