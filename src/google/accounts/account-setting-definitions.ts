import type { SettingDefinitionItem } from "obsidian";
import type { GoogleAccount } from "./google-account.ts";

export function accountSettingDefinitions(
  accounts: GoogleAccount[],
): SettingDefinitionItem {
  return {
    type: "list",
    heading: "Google accounts",
    emptyState: "No accounts connected yet.",
    items: accounts.map((account) => ({ name: account.email })),
  };
}
