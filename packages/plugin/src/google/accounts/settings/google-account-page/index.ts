import type { App, SettingDefinitionPage } from "obsidian";
import {
  featuresFullyGrantedByScopes,
  GOOGLE_FEATURE_DISPLAY_NAMES,
} from "../../../google-features.ts";
import type { GoogleAccountManager } from "../../google-account-manager.ts";
import type { GoogleAccount } from "../../google-account.ts";
import { googleAccountAccess } from "./access.ts";
import { googleAccountControls } from "./controls.ts";

export function googleAccountSettingPage(
  app: App,
  options: {
    googleAccountManager: GoogleAccountManager;
    account: GoogleAccount;
  },
): SettingDefinitionPage {
  const { googleAccountManager, account } = options;
  const isSignedInOnThisDevice = () =>
    googleAccountManager.isSignedInOnThisDevice(account.id);
  return {
    type: "page",
    name: account.email,
    displayValue: () =>
      isSignedInOnThisDevice()
        ? grantedFeaturesSummary(account)
        : "Sign in on this device",
    status: () => (isSignedInOnThisDevice() ? null : "warning"),
    items: [googleAccountAccess(options), googleAccountControls(app, options)],
  };
}

function grantedFeaturesSummary(account: GoogleAccount): string {
  const grantedFeatures = featuresFullyGrantedByScopes(account.grantedScopes);
  return (
    grantedFeatures
      .map((feature) => GOOGLE_FEATURE_DISPLAY_NAMES[feature])
      .join(", ") || "No access yet"
  );
}
