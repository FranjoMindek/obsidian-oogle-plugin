import * as v from "valibot";
import type { HttpClient, HttpResponse } from "../../../shared/types.ts";
import { GOOGLE_REVOKE_URL } from "../../google-urls.ts";
import { parseWithFallbacks } from "../../../shared/valibot.ts";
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
  private readonly http: HttpClient;
  private readonly tokenEndpointUrl: string;

  constructor({
    http,
    tokenEndpointUrl,
  }: {
    http: HttpClient;
    tokenEndpointUrl: string;
  }) {
    this.http = http;
    this.tokenEndpointUrl = tokenEndpointUrl;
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
    const response = await this.postForm(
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

    const response = await this.postForm(this.tokenEndpointUrl, body);

    if (response.status !== 200) {
      throw parseGoogleAuthError(response);
    }

    return parseGoogleTokenResponse({
      responseJson: response.json,
      requestedAtEpochMs: requestedAt,
    });
  }

  private postForm(url: string, form: URLSearchParams): Promise<HttpResponse> {
    return this.http({ url, method: "POST", body: { form } });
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
  const result = v.safeParse(TOKEN_RESPONSE_SCHEMA, responseJson);
  if (!result.success) {
    throw new GoogleAuthError("invalid_response", "Missing access token.");
  }
  const body = result.output;
  return {
    accessToken: body.access_token,
    accessTokenExpiresAtEpochMs: requestedAtEpochMs + body.expires_in * 1000,
    refreshToken: body.refresh_token,
    grantedScopes: (body.scope ?? "").split(" ").filter(Boolean),
    idToken: body.id_token,
  };
}

function parseGoogleAuthError(response: HttpResponse): GoogleAuthError {
  const body = parseWithFallbacks(OAUTH_ERROR_SCHEMA, response.json);
  return new GoogleAuthError(
    body.error ?? `http_${response.status}`,
    body.error_description,
  );
}

/** Google's token endpoint answer; other fields are ignored. */
const TOKEN_RESPONSE_SCHEMA = v.object({
  access_token: v.string(),
  expires_in: v.number(),
  /** Only on sign in, or when Google rotates it. */
  refresh_token: v.optional(v.string()),
  scope: v.optional(v.string()),
  id_token: v.optional(v.string()),
});

/** An OAuth error answer; either field may be missing. */
const OAUTH_ERROR_SCHEMA = v.object({
  error: v.fallback(v.optional(v.string()), undefined),
  error_description: v.fallback(v.optional(v.string()), undefined),
});
