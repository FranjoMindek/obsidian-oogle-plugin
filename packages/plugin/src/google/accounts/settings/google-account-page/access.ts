import type { SettingDefinition, SettingDefinitionGroup } from "obsidian";
import {
  featuresFullyGrantedByScopes,
  GOOGLE_FEATURE_DISPLAY_NAMES,
  GOOGLE_FEATURES,
} from "../../../google-features.ts";
import type { GoogleAccountManager } from "../../google-account-manager.ts";
import type { GoogleAccount } from "../../google-account.ts";

/**
 * The **Access** group on an account's page: what is allowed, **Allow ...**
 * for the rest, and how to allow less.
 */
export function googleAccountAccess(options: {
  googleAccountManager: GoogleAccountManager;
  account: GoogleAccount;
}): SettingDefinitionGroup {
  const { googleAccountManager, account } = options;
  const grantedFeatures = featuresFullyGrantedByScopes(account.grantedScopes);
  return {
    type: "group",
    heading: "Access",
    items: [
      ...GOOGLE_FEATURES.map((feature): SettingDefinition =>
        grantedFeatures.includes(feature)
          ? { name: GOOGLE_FEATURE_DISPLAY_NAMES[feature], desc: "Allowed." }
          : {
              name: `Allow ${GOOGLE_FEATURE_DISPLAY_NAMES[feature]}`,
              desc: "Opens Google to grant access.",
              action: () =>
                void googleAccountManager.requestFeatureAccess(
                  account,
                  feature,
                ),
            },
      ),
      {
        name: "Removing access",
        desc: "Google doesn't let apps give up a single permission. To allow less, disconnect this account and connect it again with only what you need.",
      },
    ],
  };
}
