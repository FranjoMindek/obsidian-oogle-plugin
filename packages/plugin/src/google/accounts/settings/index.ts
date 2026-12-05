import type { App, SettingDefinitionItem } from "obsidian";
import type { GoogleAccountManager } from "../google-account-manager.ts";
import { googleAccountsList } from "./accounts-list.ts";
import { privacyNotice } from "./privacy-notice.ts";

export function googleAccountsSettings(
  app: App,
  options: { googleAccountManager: GoogleAccountManager },
): SettingDefinitionItem[] {
  return [googleAccountsList(app, options), privacyNotice()];
}
