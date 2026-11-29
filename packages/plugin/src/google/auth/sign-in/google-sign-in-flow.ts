import { randomBase64UrlString } from "../../../shared/base64url.ts";
import {
  type GoogleFeature,
  featuresFullyGrantedByScopes,
  scopesToRequestForFeatures,
} from "../../google-features.ts";
import { GoogleAuthError } from "../google-auth-error.ts";
import {
  type GoogleOAuthConfig,
  isGoogleOAuthConfigured,
  oauthRedirectUrl,
} from "../google-oauth-config.ts";
import {
  type GoogleTokenClient,
  type GoogleTokenResponse,
} from "../tokens/google-token-client.ts";
import { buildGoogleConsentScreenUrl } from "./google-consent-screen-url.ts";
import { decodeIdTokenClaims } from "./google-id-token.ts";
import { createPkcePair } from "./pkce.ts";

export interface SignInStartRequest {
  requestedFeatures: readonly GoogleFeature[];
  /** Email of an account being signed in again. */
  loginHintEmail?: string | undefined;
}

export interface CompletedSignIn {
  accountId: string;
  email: string;
  tokens: GoogleTokenResponse;
  /** Requested features the user unticked on the consent screen. */
  deniedFeatures: GoogleFeature[];
}

/** Parameters of the `obsidian://oogle-auth` callback. */
export type SignInCallbackParams = Partial<
  Record<"code" | "state" | "error", string>
>;

export interface PendingSignIn {
  codeVerifier: string;
  requestedFeatures: readonly GoogleFeature[];
  startedAtEpochMs: number;
}

/**
 * Authorization code flow with PKCE.
 *
 * `openGoogleConsentScreen` opens Google's consent screen,
 *  the OAuth redirect page sends the browser back to Obsidian,
 * and `completeSignInFromCallback` turns that callback into tokens.
 */
export class GoogleSignInFlow {
  private readonly pendingSignInsByState = new Map<string, PendingSignIn>();
  private readonly config: GoogleOAuthConfig;
  private readonly tokenClient: GoogleTokenClient;
  private readonly openUrlInSystemBrowser: (url: string) => void;

  constructor({
    config,
    tokenClient,
    openUrlInSystemBrowser,
  }: {
    config: GoogleOAuthConfig;
    tokenClient: GoogleTokenClient;
    /** Google blocks sign in from embedded web views. */
    openUrlInSystemBrowser: (url: string) => void;
  }) {
    this.config = config;
    this.tokenClient = tokenClient;
    this.openUrlInSystemBrowser = openUrlInSystemBrowser;
  }

  public async openGoogleConsentScreen({
    requestedFeatures,
    loginHintEmail,
  }: SignInStartRequest): Promise<void> {
    assertGoogleOAuthConfigured(this.config);

    this.dropExpiredPendingSignIns();

    // `state` is a random value we use to correlate an incoming
    // authorization callback with the request that initiated.
    const state = randomBase64UrlString(16);
    const { codeChallenge, codeVerifier } = await createPkcePair();
    this.pendingSignInsByState.set(state, {
      codeVerifier,
      requestedFeatures,
      startedAtEpochMs: Date.now(),
    });

    this.openUrlInSystemBrowser(
      buildGoogleConsentScreenUrl({
        googleClientId: this.config.googleClientId,
        oauthRedirectUrl: oauthRedirectUrl(this.config),
        requestedScopes: scopesToRequestForFeatures(requestedFeatures),
        state,
        codeChallenge,
        loginHintEmail,
      }),
    );
  }

  public async completeSignInFromCallback(
    callback: SignInCallbackParams,
  ): Promise<CompletedSignIn> {
    const { codeVerifier, requestedFeatures } = this.consumePendingSignIn(
      callback.state,
    );
    assertNotDeniedAtGoogle(callback);
    assertHasAuthorizationCode(callback);

    const tokens = await this.tokenClient.exchangeAuthorizationCodeForTokens({
      code: callback.code,
      codeVerifier: codeVerifier,
      oauthRedirectUrl: oauthRedirectUrl(this.config),
    });

    assertHasIdToken(tokens);
    const { email, sub: accountId } = decodeIdTokenClaims({
      idToken: tokens.idToken,
      expectedGoogleClientId: this.config.googleClientId,
    });

    const grantedFeatures = featuresFullyGrantedByScopes(tokens.grantedScopes);

    return {
      accountId,
      email,
      tokens,
      deniedFeatures: requestedFeatures.filter(
        (f) => !grantedFeatures.includes(f),
      ),
    };
  }

  private consumePendingSignIn(state: string | undefined): PendingSignIn {
    this.dropExpiredPendingSignIns();
    const pending = state ? this.pendingSignInsByState.get(state) : undefined;
    if (!state || !pending) {
      throw new GoogleAuthError("unknown_state", "Sign in expired.");
    }
    this.pendingSignInsByState.delete(state);
    return pending;
  }

  private dropExpiredPendingSignIns(): void {
    const cutoff = Date.now() - PENDING_SIGN_IN_TIMEOUT_MS;
    for (const [state, pending] of this.pendingSignInsByState) {
      if (pending.startedAtEpochMs < cutoff)
        this.pendingSignInsByState.delete(state);
    }
  }
}

function assertGoogleOAuthConfigured(config: GoogleOAuthConfig): void {
  if (!isGoogleOAuthConfigured(config)) {
    throw new GoogleAuthError("not_configured");
  }
}

/** Google sends `error`, e.g. `access_denied`, when the user cancels. */
function assertNotDeniedAtGoogle(callback: SignInCallbackParams): void {
  if (callback.error) throw new GoogleAuthError(callback.error);
}

function assertHasAuthorizationCode(
  callback: SignInCallbackParams,
): asserts callback is SignInCallbackParams & { code: string } {
  if (!callback.code) throw new GoogleAuthError("missing_code");
}

function assertHasIdToken(
  tokenResponse: GoogleTokenResponse,
): asserts tokenResponse is GoogleTokenResponse & { idToken: string } {
  if (!tokenResponse.idToken) throw new GoogleAuthError("missing_id_token");
}

const PENDING_SIGN_IN_TIMEOUT_MS = 10 * 60 * 1_000;
