import { afterEach, describe, expect, it, vi } from "vitest";
import { GoogleAuthError } from "../../../../src/google/auth/google-auth-error.ts";
import { GoogleTokenClient } from "../../../../src/google/auth/tokens/google-token-client.ts";
import { GOOGLE_REVOKE_URL } from "../../../../src/google/google-urls.ts";
import { fakePostUrlEncodedForm } from "../fakes.ts";

describe("GoogleTokenClient", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("exchanges a code without client credentials", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_000);
    const { post, sent } = fakePostUrlEncodedForm({
      status: 200,
      json: {
        access_token: "a1",
        expires_in: 3600,
        refresh_token: "r1",
        scope: "openid email",
        id_token: "id",
      },
    });
    const client = new GoogleTokenClient({
      tokenEndpointUrl: TOKEN_ENDPOINT_URL,
      postUrlEncodedForm: post,
    });

    const tokenResponse = await client.exchangeAuthorizationCodeForTokens({
      code: "c",
      codeVerifier: "v",
      oauthRedirectUrl: "https://auth.example/callback",
    });

    expect(tokenResponse).toEqual({
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 1_000 + 3_600_000,
      refreshToken: "r1",
      grantedScopes: ["openid", "email"],
      idToken: "id",
    });
    expect(sent).toEqual([
      {
        url: TOKEN_ENDPOINT_URL,
        body: {
          grant_type: "authorization_code",
          code: "c",
          code_verifier: "v",
          redirect_uri: "https://auth.example/callback",
        },
      },
    ]);
  });

  it("turns OAuth errors into GoogleAuthError", async () => {
    const { post } = fakePostUrlEncodedForm({
      status: 400,
      json: { error: "invalid_grant" },
    });
    const error = await new GoogleTokenClient({
      tokenEndpointUrl: TOKEN_ENDPOINT_URL,
      postUrlEncodedForm: post,
    })
      .refreshAccessToken("r1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoogleAuthError);
    expect((error as GoogleAuthError).isRefreshTokenRevokedOrExpired).toBe(
      true,
    );
  });

  it("reports non JSON failures by status", async () => {
    const { post } = fakePostUrlEncodedForm({ status: 502, json: undefined });
    await expect(
      new GoogleTokenClient({
        tokenEndpointUrl: TOKEN_ENDPOINT_URL,
        postUrlEncodedForm: post,
      }).refreshAccessToken("r1"),
    ).rejects.toThrow("http_502");
  });

  it("rejects a response without an access token", async () => {
    const { post } = fakePostUrlEncodedForm({
      status: 200,
      json: { expires_in: 1 },
    });
    await expect(
      new GoogleTokenClient({
        tokenEndpointUrl: TOKEN_ENDPOINT_URL,
        postUrlEncodedForm: post,
      }).refreshAccessToken("r1"),
    ).rejects.toThrow("invalid_response");
  });

  it("revokes at Google and ignores already invalid tokens", async () => {
    const { post, sent } = fakePostUrlEncodedForm({ status: 400, json: {} });
    await new GoogleTokenClient({
      tokenEndpointUrl: TOKEN_ENDPOINT_URL,
      postUrlEncodedForm: post,
    }).revokeRefreshToken("r1");
    expect(sent).toEqual([{ url: GOOGLE_REVOKE_URL, body: { token: "r1" } }]);
  });
});

const TOKEN_ENDPOINT_URL = "https://auth.example/token";
