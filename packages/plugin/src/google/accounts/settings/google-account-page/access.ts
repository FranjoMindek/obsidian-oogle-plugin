import type { SettingDefinition, SettingDefinitionGroup } from "obsidian";
import {
  GOOGLE_FEATURE_DISPLAY_NAMES,
  GOOGLE_FEATURES,
} from "../../../google-features.ts";
import type {
  GoogleAccountManager,
  ConnectedGoogleAccount,
} from "../../google-account-manager.ts";

/**
 * The **Access** group on an account's page: what is allowed, **Allow ...**
 * for the rest, and how to allow less.
 */
export function googleAccountAccess(options: {
  googleAccountManager: GoogleAccountManager;
  account: ConnectedGoogleAccount;
}): SettingDefinitionGroup {
  const { googleAccountManager, account } = options;
  return {
    type: "group",
    heading: "Access",
    items: [
      ...GOOGLE_FEATURES.map((feature): SettingDefinition =>
        account.access[feature] === "not-granted"
          ? {
              name: `Allow ${GOOGLE_FEATURE_DISPLAY_NAMES[feature]}`,
              desc: "Opens Google to grant access.",
              action: () =>
                void googleAccountManager.requestAdditionalFeature(
                  account.id,
                  feature,
                ),
            }
          : { name: GOOGLE_FEATURE_DISPLAY_NAMES[feature], desc: "Allowed." },
      ),
      {
        name: "Removing access",
        desc: "Google doesn't let apps give up a single permission. To allow less, disconnect this account and connect it again with only what you need.",
      },
    ],
  };
}
