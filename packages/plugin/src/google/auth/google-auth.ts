import type { GoogleFeature } from "../google-features.ts";
import {
  type GoogleOAuthConfig,
  tokenEndpointUrl,
} from "./google-oauth-config.ts";
import {
  GoogleSignInFlow,
  type SignInCallbackParams,
  type SignInStartRequest,
} from "./sign-in/google-sign-in-flow.ts";
import { GoogleAuthTokenManager } from "./tokens/google-auth-token-manager.ts";
import { GoogleTokenClient } from "./tokens/google-token-client.ts";
import {
  GoogleRefreshTokenStore,
  type ObsidianSecretStorage,
} from "./tokens/refresh-token-store.ts";

/** Who signed in and what they allowed. */
export interface SignedInGoogleAccount {
  accountId: string;
  email: string;
  grantedScopes: string[];
  /** Requested features the user unticked on the consent screen. */
  deniedFeatures: GoogleFeature[];
}

export class GoogleAuth {
  private readonly signInFlow: GoogleSignInFlow;
  private readonly authTokenManager: GoogleAuthTokenManager;

  constructor({
    oauthConfig,
    obsidianSecretStorage,
  }: {
    oauthConfig: GoogleOAuthConfig;
    obsidianSecretStorage: ObsidianSecretStorage;
  }) {
    const tokenClient = new GoogleTokenClient({
      tokenEndpointUrl: tokenEndpointUrl(oauthConfig),
    });

    this.signInFlow = new GoogleSignInFlow({
      oauthConfig,
      tokenClient,
    });
    this.authTokenManager = new GoogleAuthTokenManager({
      tokenClient,
      refreshTokenStore: new GoogleRefreshTokenStore(obsidianSecretStorage),
    });
  }

  public startSignIn(request: SignInStartRequest): Promise<void> {
    return this.signInFlow.openConsentScreen(request);
  }

  public async finishSignIn(
    callback: SignInCallbackParams,
  ): Promise<SignedInGoogleAccount> {
    const { accountId, email, tokens, deniedFeatures } =
      await this.signInFlow.exchangeCallbackForTokens(callback);
    this.authTokenManager.storeTokensFromSignIn(accountId, tokens);

    return {
      accountId,
      email,
      grantedScopes: tokens.grantedScopes,
      deniedFeatures,
    };
  }

  public getValidAccessToken(accountId: string): Promise<string> {
    return this.authTokenManager.getValidAccessToken(accountId);
  }

  public isSignedInOnThisDevice(accountId: string): boolean {
    return this.authTokenManager.hasRefreshTokenOnThisDevice(accountId);
  }

  // TODO: do we have to retry this? research?
  /** Tokens on this device are deleted even when Google can't be reached. */
  public signOut(accountId: string): Promise<void> {
    return this.authTokenManager.revokeAtGoogleAndDeleteTokensOnThisDevice(
      accountId,
    );
  }

  /** Google rejected the stored refresh token, so the user must sign in again. */
  public onRefreshTokenRevoked(
    listener: (accountId: string) => void,
  ): () => void {
    return this.authTokenManager.onRefreshTokenRevoked(listener);
  }
}
