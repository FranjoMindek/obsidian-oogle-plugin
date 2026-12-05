import { Notice } from "obsidian";
import type OoglePlugin from "../../main.ts";
import { requestUrlHttpClient } from "../../obsidian/http-client.ts";
import { parseGoogleOAuthConfig } from "../auth/google-oauth-config.ts";
import {
  GoogleAccountManager,
  type SignInCallbackParams,
} from "./google-account-manager.ts";

export function setupGoogleAccountManager(
  plugin: OoglePlugin,
): GoogleAccountManager {
  const googleAccountManager = new GoogleAccountManager({
    settings: plugin.settings,
    http: requestUrlHttpClient,
    oauthConfig: parseGoogleOAuthConfig(import.meta.env),
    secretStorage: plugin.app.secretStorage,
    saveSettings: () => plugin.saveSettings(),
    showNotice: (message) => new Notice(message),
  });

  plugin.registerObsidianProtocolHandler(
    SIGN_IN_CALLBACK_PROTOCOL_ACTION,
    (params) => {
      void googleAccountManager.handleSignInCallback(
        signInCallbackParamsFromProtocolParams(params),
      );
    },
  );
  return googleAccountManager;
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
