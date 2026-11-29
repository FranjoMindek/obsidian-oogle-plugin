import {
  type GoogleFeature,
  featuresFullyGrantedByScopes,
  scopesToRequestForFeatures,
} from "../../google-features.ts";
import { buildGoogleConsentScreenUrl } from "./google-consent-screen-url.ts";
import { decodeIdTokenClaimsWithoutVerifyingSignature } from "./google-id-token.ts";
import {
  type GoogleOAuthConfig,
  authWorkerCallbackUrl,
  isGoogleOAuthConfigured,
} from "../google-oauth-config.ts";
import {
  type GoogleTokenClient,
  type GoogleTokenResponse,
} from "../tokens/google-token-client.ts";
import { createPkcePair, randomBase64UrlString } from "./pkce.ts";
import { GoogleAuthError } from "../google-auth-error.ts";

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

/**
 * Authorization code flow with PKCE. `openGoogleConsentScreen` opens Google's
 * consent screen, the auth worker sends the browser back to Obsidian, and
 * `completeSignInFromCallback` turns that callback into tokens.
 */
export interface GoogleSignInFlowDependencies {
  config: GoogleOAuthConfig;
  tokenClient: GoogleTokenClient;
  /** Google blocks sign in from embedded web views. */
  openUrlInSystemBrowser: (url: string) => void;
  nowEpochMs?: (() => number) | undefined;
}

export class GoogleSignInFlow {
  private readonly pendingSignInsByState = new Map<string, PendingSignIn>();
  private readonly config: GoogleOAuthConfig;
  private readonly tokenClient: GoogleTokenClient;
  private readonly openUrlInSystemBrowser: (url: string) => void;
  private readonly nowEpochMs: () => number;

  constructor(dependencies: GoogleSignInFlowDependencies) {
    this.config = dependencies.config;
    this.tokenClient = dependencies.tokenClient;
    this.openUrlInSystemBrowser = dependencies.openUrlInSystemBrowser;
    this.nowEpochMs = dependencies.nowEpochMs ?? Date.now;
  }

  async openGoogleConsentScreen(request: SignInStartRequest): Promise<void> {
    if (!isGoogleOAuthConfigured(this.config)) {
      throw new GoogleAuthError("not_configured");
    }
    this.dropExpiredPendingSignIns();
    const pkce = await createPkcePair();
    const state = randomBase64UrlString(16);
    this.pendingSignInsByState.set(state, {
      codeVerifier: pkce.codeVerifier,
      requestedFeatures: request.requestedFeatures,
      startedAtEpochMs: this.nowEpochMs(),
    });
    this.openUrlInSystemBrowser(
      buildGoogleConsentScreenUrl({
        googleAuthorizeUrl: this.config.googleAuthorizeUrl,
        googleClientId: this.config.googleClientId,
        authWorkerCallbackUrl: authWorkerCallbackUrl(this.config),
        requestedScopes: scopesToRequestForFeatures(request.requestedFeatures),
        state,
        codeChallenge: pkce.codeChallenge,
        loginHintEmail: request.loginHintEmail,
      }),
    );
  }

  async completeSignInFromCallback(
    callback: SignInCallbackParams,
  ): Promise<CompletedSignIn> {
    this.dropExpiredPendingSignIns();
    const pending = callback.state
      ? this.pendingSignInsByState.get(callback.state)
      : undefined;
    if (!callback.state || !pending) {
      throw new GoogleAuthError("unknown_state", "Sign in expired.");
    }
    this.pendingSignInsByState.delete(callback.state);
    if (callback.error) throw new GoogleAuthError(callback.error);
    if (!callback.code) throw new GoogleAuthError("missing_code");

    const tokenResponse =
      await this.tokenClient.exchangeAuthorizationCodeForTokens({
        code: callback.code,
        codeVerifier: pending.codeVerifier,
        authWorkerCallbackUrl: authWorkerCallbackUrl(this.config),
      });
    if (!tokenResponse.idToken) throw new GoogleAuthError("missing_id_token");
    const claims = decodeIdTokenClaimsWithoutVerifyingSignature(
      tokenResponse.idToken,
    );
    const granted = featuresFullyGrantedByScopes(tokenResponse.grantedScopes);
    return {
      accountId: claims.sub,
      email: claims.email,
      tokens: tokenResponse,
      deniedFeatures: pending.requestedFeatures.filter(
        (f) => !granted.includes(f),
      ),
    };
  }

  private dropExpiredPendingSignIns(): void {
    const cutoff = this.nowEpochMs() - PENDING_SIGN_IN_TIMEOUT_MS;
    for (const [state, pending] of this.pendingSignInsByState) {
      if (pending.startedAtEpochMs < cutoff)
        this.pendingSignInsByState.delete(state);
    }
  }
}

interface PendingSignIn {
  codeVerifier: string;
  requestedFeatures: readonly GoogleFeature[];
  startedAtEpochMs: number;
}

const PENDING_SIGN_IN_TIMEOUT_MS = 10 * 60_000;
