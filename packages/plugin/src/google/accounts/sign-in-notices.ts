import { GoogleAuthError } from "../auth/google-auth-error.ts";
import {
  GOOGLE_FEATURE_DISPLAY_NAMES,
  type GoogleFeature,
} from "../google-features.ts";

export function signInSuccessNotice({
  email,
  isNewAccount,
  deniedFeatures,
}: {
  email: string;
  isNewAccount: boolean;
  /** Requested features the user unticked on Google's consent screen. */
  deniedFeatures: readonly GoogleFeature[];
}): string {
  const connected = isNewAccount ? `Connected ${email}.` : `Updated ${email}.`;

  if (deniedFeatures.length === 0) {
    return connected;
  }

  const deniedFeaturesNames = deniedFeatures
    .map((feature) => GOOGLE_FEATURE_DISPLAY_NAMES[feature])
    .join(", ");

  return `${connected} Access to ${deniedFeaturesNames} wasn't granted.`;
}

export function signInErrorNotice(error: unknown): string {
  if (error instanceof GoogleAuthError) {
    switch (error.oauthErrorCode) {
      case "not_configured":
        return "Google sign in isn't set up in this build of Oogle.";
      case "access_denied":
        return "Google sign in was cancelled.";
      case "unknown_state":
        return "Google sign in expired. Try again.";
      case "invalid_grant":
        return "Google sign in code expired. Try again.";
    }
  }
  return "Google sign in failed. Try again.";
}
