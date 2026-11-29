import type {
  JsonHttpResponse,
  PostUrlEncodedForm,
} from "../../../shared/types.ts";
import { GOOGLE_REVOKE_URL } from "../../google-urls.ts";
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
  tokenEndpointUrl: string;
}

/**
 * Talks to the token endpoint.
 * The token endpoint adds the client credentials, so none are sent from here.
 */
export class GoogleTokenClient {
  private readonly tokenEndpointUrl: string;
  private readonly postUrlEncodedForm: PostUrlEncodedForm;

  constructor({
    tokenEndpointUrl,
    postUrlEncodedForm,
  }: {
    tokenEndpointUrl: string;
    postUrlEncodedForm: PostUrlEncodedForm;
  }) {
    this.tokenEndpointUrl = tokenEndpointUrl;
    this.postUrlEncodedForm = postUrlEncodedForm;
  }

  public exchangeAuthorizationCodeForTokens({
    code,
    codeVerifier,
    oauthRedirectUrl,
  }: {
    code: string;
    codeVerifier: string;
    oauthRedirectUrl: string;
  }): Promise<GoogleTokenResponse> {
    return this.postToTokenEndpoint(
      new URLSearchParams({
        grant_type: "authorization_code",
        code,
        code_verifier: codeVerifier,
        redirect_uri: oauthRedirectUrl,
      }),
    );
  }

  public refreshAccessToken(
    refreshToken: string,
  ): Promise<GoogleTokenResponse> {
    return this.postToTokenEndpoint(
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
    );
  }

  /** Revoking a refresh token removes the whole grant for that account. */
  public async revokeRefreshToken(token: string): Promise<void> {
    const response = await this.postUrlEncodedForm(
      GOOGLE_REVOKE_URL,
      new URLSearchParams({ token }),
    );
    // TODO: check if we have to be more granular here
    // 400 means the token was already invalid, which is the goal anyway.
    if (response.status >= 500) {
      throw new GoogleAuthError("revoke_failed", `HTTP ${response.status}`);
    }
  }

  private async postToTokenEndpoint(
    body: URLSearchParams,
  ): Promise<GoogleTokenResponse> {
    const requestedAt = Date.now();

    const response = await this.postUrlEncodedForm(this.tokenEndpointUrl, body);

    if (response.status !== 200) {
      throw googleAuthErrorFromHttpResponse(response);
    }

    return parseGoogleTokenResponse({
      responseJson: response.json,
      requestedAtEpochMs: requestedAt,
    });
  }
}

function parseGoogleTokenResponse({
  responseJson,
  requestedAtEpochMs,
}: {
  responseJson: unknown;
  /** When the request was sent, since `expires_in` counts from then. */
  requestedAtEpochMs: number;
}): GoogleTokenResponse {
  const body = asRecordOrEmptyObject(responseJson);

  const accessToken = body["access_token"];
  const expiresIn = body["expires_in"];
  if (typeof accessToken !== "string" || typeof expiresIn !== "number") {
    throw new GoogleAuthError("invalid_response", "Missing access token.");
  }

  return {
    accessToken,
    accessTokenExpiresAtEpochMs: requestedAtEpochMs + expiresIn * 1000,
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
