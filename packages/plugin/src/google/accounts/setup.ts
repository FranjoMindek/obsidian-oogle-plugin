import { Notice } from "obsidian";
import type OoglePlugin from "../../main.ts";
import { GoogleAuth } from "../auth/google-auth.ts";
import { parseGoogleOAuthConfig } from "../auth/google-oauth-config.ts";
import type { SignInCallbackParams } from "../auth/sign-in/google-sign-in-flow.ts";
import { GoogleAccountManager } from "./google-account-manager.ts";

export function setupGoogleAccounts(plugin: OoglePlugin): GoogleAccountManager {
  const accountManager = new GoogleAccountManager({
    settings: plugin.settings,
    googleAuth: new GoogleAuth({
      oauthConfig: parseGoogleOAuthConfig(import.meta.env),
      obsidianSecretStorage: plugin.app.secretStorage,
    }),
    saveSettings: () => plugin.saveSettings(),
    showNotice: (message) => new Notice(message),
  });

  plugin.registerObsidianProtocolHandler(
    SIGN_IN_CALLBACK_PROTOCOL_ACTION,
    (params) => {
      void accountManager.handleSignInCallback(
        signInCallbackParamsFromProtocolParams(params),
      );
    },
  );
  return accountManager;
}

function signInCallbackParamsFromProtocolParams(
  params: Record<string, string>,
): SignInCallbackParams {
  const { code, state, error } = params;
  return {
    ...(code ? { code } : {}),
    ...(state ? { state } : {}),
    ...(error ? { error } : {}),
  };
}

/** Matches the `obsidian://oogle-auth` URL the auth worker redirects to. */
const SIGN_IN_CALLBACK_PROTOCOL_ACTION = "oogle-auth";
