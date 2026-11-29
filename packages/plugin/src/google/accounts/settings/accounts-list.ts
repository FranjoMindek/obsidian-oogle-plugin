import type { App, SettingDefinitionList } from "obsidian";
import { ConfirmationModal, type SettingDefinitionAddItem } from "obsidian";
import {
  GOOGLE_FEATURE_DISPLAY_NAMES,
  GOOGLE_FEATURES,
  type GoogleFeature,
} from "../../google-features.ts";
import type { GoogleAccountManager } from "../google-account-manager.ts";
import { googleAccountSettingPage } from "./google-account-page/index.ts";

export function googleAccountList(
  app: App,
  options: { googleAccountManager: GoogleAccountManager },
): SettingDefinitionList {
  const { googleAccountManager } = options;
  return {
    type: "list",
    heading: "Google accounts",
    emptyState: "No accounts connected yet.",
    items: googleAccountManager.connectedAccounts.map((account) =>
      googleAccountSettingPage(app, { googleAccountManager, account }),
    ),
    addItem: connectAccountAction(app, { googleAccountManager }),
  };
}

function connectAccountAction(
  app: App,
  options: { googleAccountManager: GoogleAccountManager },
): SettingDefinitionAddItem {
  return {
    name: "Connect account",
    action: () =>
      openConnectAccountModal(app, {
        onContinue: (selectedFeatures) => {
          void options.googleAccountManager.connectNewAccount(selectedFeatures);
        },
      }),
  };
}

/** Lets the user pick which features to grant before going to Google. */
function openConnectAccountModal(
  app: App,
  options: { onContinue: (selectedFeatures: GoogleFeature[]) => void },
): void {
  const selectedFeatures = new Set<GoogleFeature>();
  const modal = new ConfirmationModal(app)
    .setTitle("Connect Google account")
    .setContent(
      "Pick what Oogle may access. You can allow more later. Google opens in your browser.",
    );
  for (const feature of GOOGLE_FEATURES) {
    modal.addCheckbox(
      GOOGLE_FEATURE_DISPLAY_NAMES[feature],
      (checked: boolean) => {
        if (checked) selectedFeatures.add(feature);
        else selectedFeatures.delete(feature);
      },
    );
  }
  modal
    .addButton((button) =>
      button
        .setButtonText("Continue to Google")
        .setCta()
        .onClick(() => options.onContinue([...selectedFeatures])),
    )
    .addCancelButton()
    .open();
}
