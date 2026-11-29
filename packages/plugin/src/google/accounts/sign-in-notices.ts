import {
  GOOGLE_FEATURE_DISPLAY_NAMES,
  type GoogleFeature,
} from "../google-features.ts";
import { GoogleAuthError } from "../auth/google-auth-error.ts";

export function signInSuccessNotice(signIn: {
  email: string;
  isNewAccount: boolean;
  /** Requested features the user unticked on Google's consent screen. */
  deniedFeatures: readonly GoogleFeature[];
}): string {
  const { email, isNewAccount, deniedFeatures } = signIn;
  const connected = isNewAccount ? `Connected ${email}.` : `Updated ${email}.`;
  if (deniedFeatures.length === 0) return connected;
  const names = deniedFeatures
    .map((feature) => GOOGLE_FEATURE_DISPLAY_NAMES[feature])
    .join(", ");
  return `${connected} Access to ${names} wasn't granted.`;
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
