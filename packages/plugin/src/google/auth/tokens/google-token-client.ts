import type {
  JsonHttpResponse,
  PostUrlEncodedForm,
} from "../../../shared/types.ts";
import { GoogleAuthError } from "../google-auth-error.ts";

export interface GoogleTokenResponse {
  accessToken: string;
  /** Epoch milliseconds. */
  accessTokenExpiresAtEpochMs: number;
  /** Only present on sign in, or when Google rotates it. */
  refreshToken?: string | undefined;
  grantedScopes: string[];
  idToken?: string | undefined;
}

export interface GoogleTokenClientUrls {
  authWorkerTokenUrl: string;
  googleRevokeUrl: string;
}

/**
 * Talks to the token endpoint, which is Oogle's auth worker. The worker adds
 * the client credentials, so none are sent from here.
 */
export interface GoogleTokenClientDependencies {
  urls: GoogleTokenClientUrls;
  postUrlEncodedForm: PostUrlEncodedForm;
  nowEpochMs?: (() => number) | undefined;
}

export class GoogleTokenClient {
  private readonly urls: GoogleTokenClientUrls;
  private readonly postUrlEncodedForm: PostUrlEncodedForm;
  private readonly nowEpochMs: () => number;

  constructor(dependencies: GoogleTokenClientDependencies) {
    this.urls = dependencies.urls;
    this.postUrlEncodedForm = dependencies.postUrlEncodedForm;
    this.nowEpochMs = dependencies.nowEpochMs ?? Date.now;
  }

  exchangeAuthorizationCodeForTokens(request: {
    code: string;
    codeVerifier: string;
    authWorkerCallbackUrl: string;
  }): Promise<GoogleTokenResponse> {
    return this.postToAuthWorkerTokenEndpoint(
      new URLSearchParams({
        grant_type: "authorization_code",
        code: request.code,
        code_verifier: request.codeVerifier,
        redirect_uri: request.authWorkerCallbackUrl,
      }),
    );
  }

  refreshAccessToken(refreshToken: string): Promise<GoogleTokenResponse> {
    return this.postToAuthWorkerTokenEndpoint(
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
    );
  }

  /** Revoking a refresh token removes the whole grant for that account. */
  async revokeRefreshToken(token: string): Promise<void> {
    const response = await this.postUrlEncodedForm(
      this.urls.googleRevokeUrl,
      new URLSearchParams({ token }),
    );
    // 400 means the token was already invalid, which is the goal anyway.
    if (response.status >= 500) {
      throw new GoogleAuthError("revoke_failed", `HTTP ${response.status}`);
    }
  }

  private async postToAuthWorkerTokenEndpoint(
    body: URLSearchParams,
  ): Promise<GoogleTokenResponse> {
    const requestedAt = this.nowEpochMs();
    const response = await this.postUrlEncodedForm(
      this.urls.authWorkerTokenUrl,
      body,
    );
    if (response.status !== 200)
      throw googleAuthErrorFromHttpResponse(response);
    return parseGoogleTokenResponse({
      responseJson: response.json,
      requestedAtEpochMs: requestedAt,
    });
  }
}

export function parseGoogleTokenResponse(response: {
  responseJson: unknown;
  /** When the request was sent, since `expires_in` counts from then. */
  requestedAtEpochMs: number;
}): GoogleTokenResponse {
  const body = asRecordOrEmptyObject(response.responseJson);
  const accessToken = body["access_token"];
  const expiresIn = body["expires_in"];
  if (typeof accessToken !== "string" || typeof expiresIn !== "number") {
    throw new GoogleAuthError("invalid_response", "Missing access token.");
  }
  return {
    accessToken,
    accessTokenExpiresAtEpochMs: response.requestedAtEpochMs + expiresIn * 1000,
    refreshToken: stringOrUndefined(body["refresh_token"]),
    grantedScopes: (stringOrUndefined(body["scope"]) ?? "")
      .split(" ")
      .filter(Boolean),
    idToken: stringOrUndefined(body["id_token"]),
  };
}

function googleAuthErrorFromHttpResponse(
  response: JsonHttpResponse,
): GoogleAuthError {
  const body = asRecordOrEmptyObject(response.json);
  const code = stringOrUndefined(body["error"]) ?? `http_${response.status}`;
  return new GoogleAuthError(
    code,
    stringOrUndefined(body["error_description"]),
  );
}

function asRecordOrEmptyObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
