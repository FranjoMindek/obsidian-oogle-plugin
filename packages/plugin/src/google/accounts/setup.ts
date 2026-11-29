import { Notice } from "obsidian";
import type OoglePlugin from "../../main.ts";
import { postUrlEncodedForm } from "../../obsidian/url-encoded-form.ts";
import {
  parseGoogleOAuthConfig,
  tokenEndpointUrl,
} from "../auth/google-oauth-config.ts";
import {
  GoogleSignInFlow,
  type SignInCallbackParams,
} from "../auth/sign-in/google-sign-in-flow.ts";
import { GoogleAuthTokenManager } from "../auth/tokens/google-auth-token-manager.ts";
import { GoogleTokenClient } from "../auth/tokens/google-token-client.ts";
import { GoogleRefreshTokenStore } from "../auth/tokens/refresh-token-store.ts";
import { GoogleAccountManager } from "./google-account-manager.ts";

export function setupGoogleAccounts(plugin: OoglePlugin): GoogleAccountManager {
  // TODO: something with the structure here still does not sit well with me,
  //       refactor it with time.
  const config = parseGoogleOAuthConfig(import.meta.env);
  const tokenClient = new GoogleTokenClient({
    tokenEndpointUrl: tokenEndpointUrl(config),
    postUrlEncodedForm,
  });
  const accountManager = new GoogleAccountManager({
    settings: plugin.settings,
    signInFlow: new GoogleSignInFlow({
      config,
      tokenClient,
      openUrlInSystemBrowser,
    }),
    authTokenManager: new GoogleAuthTokenManager({
      tokenClient,
      refreshTokenStore: new GoogleRefreshTokenStore(plugin.app.secretStorage),
    }),
    saveSettings: () => plugin.saveSettings(),
    showNotice: (message) => new Notice(message),
  });

  plugin.registerObsidianProtocolHandler(
    SIGN_IN_CALLBACK_PROTOCOL_ACTION,
    (params) => {
      void accountManager.completeSignInFromCallback(
        signInCallbackParamsFromProtocolParams(params),
      );
    },
  );
  return accountManager;
}

/** The system browser, since Google blocks sign in from embedded views. */
function openUrlInSystemBrowser(url: string): void {
  window.open(url);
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
