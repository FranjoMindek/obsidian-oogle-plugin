import type { App, SettingDefinitionPage } from "obsidian";
import {
  GOOGLE_FEATURE_DISPLAY_NAMES,
  GOOGLE_FEATURES,
} from "../../../google-features.ts";
import type {
  GoogleAccountManager,
  ConnectedGoogleAccount,
} from "../../google-account-manager.ts";
import { googleAccountAccess } from "./access.ts";
import { googleAccountControls } from "./controls.ts";

export function googleAccountSettingPage(
  app: App,
  options: {
    googleAccountManager: GoogleAccountManager;
    account: ConnectedGoogleAccount;
  },
): SettingDefinitionPage {
  const { account } = options;
  return {
    type: "page",
    name: account.email,
    displayValue: () =>
      account.signedInOnThisDevice
        ? grantedFeaturesSummary(account)
        : "Sign in on this device",
    status: () => (account.signedInOnThisDevice ? null : "warning"),
    items: [googleAccountAccess(options), googleAccountControls(app, options)],
  };
}

function grantedFeaturesSummary(account: ConnectedGoogleAccount): string {
  return (
    GOOGLE_FEATURES.filter(
      (feature) => account.access[feature] !== "not-granted",
    )
      .map((feature) => GOOGLE_FEATURE_DISPLAY_NAMES[feature])
      .join(", ") || "No access yet"
  );
}
