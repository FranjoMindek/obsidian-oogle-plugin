import type { App, SettingDefinition, SettingDefinitionGroup } from "obsidian";
import { ConfirmationModal } from "obsidian";
import { clickSettingPageBackButton } from "../../../../obsidian/browser.ts";
import type {
  GoogleAccountManager,
  ConnectedGoogleAccount,
} from "../../google-account-manager.ts";

interface AccountControlOptions {
  googleAccountManager: GoogleAccountManager;
  account: ConnectedGoogleAccount;
}

export function googleAccountControls(
  app: App,
  options: AccountControlOptions,
): SettingDefinitionGroup {
  return {
    type: "group",
    items: [signInAgainSetting(options), disconnectSetting(app, options)],
  };
}

function signInAgainSetting(options: AccountControlOptions): SettingDefinition {
  const { googleAccountManager, account } = options;
  return {
    name: account.signedInOnThisDevice
      ? "Sign in again"
      : "Sign in on this device",
    desc: "Opens Google to renew access for this account.",
    action: () => void googleAccountManager.signInAgain(account.id),
  };
}

/**
 * Goes back to the accounts list once confirmed,
 * since the page of a removed account renders empty.
 */
function disconnectSetting(
  app: App,
  options: AccountControlOptions,
): SettingDefinition {
  return {
    name: "Disconnect",
    desc: "Revokes Oogle's access at Google and removes the account from this vault.",
    render: (setting) => {
      setting.addButton((button) =>
        button
          .setButtonText("Disconnect")
          .setDestructive()
          .onClick(() =>
            confirmThenDisconnectAccount(app, {
              ...options,
              beforeDisconnect: () =>
                clickSettingPageBackButton(setting.settingEl),
            }),
          ),
      );
    },
  };
}

function confirmThenDisconnectAccount(
  app: App,
  options: {
    googleAccountManager: GoogleAccountManager;
    account: ConnectedGoogleAccount;
    /** Runs once the user confirms, before the account is removed. */
    beforeDisconnect?: () => void;
  },
): void {
  const { googleAccountManager, account, beforeDisconnect } = options;
  new ConfirmationModal(app)
    .setTitle("Disconnect account")
    .setContent(
      `Oogle loses access to ${account.email} on all your devices. Your Google data stays as it is.`,
    )
    .addButton((button) =>
      button
        .setButtonText("Disconnect")
        .setDestructive()
        .setCta()
        .onClick(() => {
          beforeDisconnect?.();
          void googleAccountManager.disconnectAccount(account.id);
        }),
    )
    .addCancelButton()
    .open();
}
