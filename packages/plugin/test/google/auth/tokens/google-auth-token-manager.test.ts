import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GoogleAuthTokenManager,
  GoogleSignInRequiredError,
} from "../../../../src/google/auth/tokens/google-auth-token-manager.ts";
import { GoogleTokenClient } from "../../../../src/google/auth/tokens/google-token-client.ts";
import { GoogleRefreshTokenStore } from "../../../../src/google/auth/tokens/refresh-token-store.ts";
import type { JsonHttpResponse } from "../../../../src/shared/types.ts";
import { answerPostsWith, InMemorySecretStorage } from "../fakes.ts";

vi.mock("../../../../src/obsidian/url-encoded-form.ts");

describe("GoogleAuthTokenManager", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reuses a fresh token", async () => {
    const { tokenManager, sent } = setup();
    tokenManager.storeTokensFromSignIn("ada", {
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 600_000,
      refreshToken: "r1",
      grantedScopes: [],
    });

    expect(await tokenManager.getValidAccessToken("ada")).toBe("a1");
    expect(sent).toEqual([]);
  });

  it("refreshes a token close to expiry once for concurrent callers", async () => {
    const { tokenManager, sent } = setup(tokenResponse("a2"));
    tokenManager.storeTokensFromSignIn("ada", {
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 30_000,
      refreshToken: "r1",
      grantedScopes: [],
    });

    const tokens = await Promise.all([
      tokenManager.getValidAccessToken("ada"),
      tokenManager.getValidAccessToken("ada"),
    ]);

    expect(tokens).toEqual(["a2", "a2"]);
    expect(sent).toHaveLength(1);
  });

  it("asks to sign in when there is no refresh token", async () => {
    const { tokenManager } = setup();
    await expect(
      tokenManager.getValidAccessToken("ada"),
    ).rejects.toBeInstanceOf(GoogleSignInRequiredError);
  });

  it("forgets a revoked account and reports it", async () => {
    const { tokenManager, secrets, onRefreshTokenRevoked } = setup({
      status: 400,
      json: { error: "invalid_grant" },
    });
    tokenManager.storeTokensFromSignIn("ada", {
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 0,
      refreshToken: "r1",
      grantedScopes: [],
    });

    await expect(
      tokenManager.getValidAccessToken("ada"),
    ).rejects.toBeInstanceOf(GoogleSignInRequiredError);
    expect(onRefreshTokenRevoked).toHaveBeenCalledWith("ada");
    expect(tokenManager.hasRefreshTokenOnThisDevice("ada")).toBe(false);
    expect([...secrets.secrets.values()]).toEqual([""]);
  });

  it("rejects a sign in without any refresh token", () => {
    const { tokenManager } = setup();
    expect(() =>
      tokenManager.storeTokensFromSignIn("ada", {
        accessToken: "a1",
        accessTokenExpiresAtEpochMs: 600_000,
        grantedScopes: [],
      }),
    ).toThrow("missing_refresh_token");
  });

  it("deletes tokens locally even when revoking at Google fails", async () => {
    const { tokenManager } = setup({ status: 503, json: undefined });
    tokenManager.storeTokensFromSignIn("ada", {
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 600_000,
      refreshToken: "r1",
      grantedScopes: [],
    });

    await expect(
      tokenManager.revokeAtGoogleAndDeleteTokensOnThisDevice("ada"),
    ).rejects.toThrow();
    expect(tokenManager.hasRefreshTokenOnThisDevice("ada")).toBe(false);
  });

  it("keeps the account on other errors", async () => {
    const { tokenManager } = setup({ status: 503, json: undefined });
    tokenManager.storeTokensFromSignIn("ada", {
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 0,
      refreshToken: "r1",
      grantedScopes: [],
    });

    await expect(tokenManager.getValidAccessToken("ada")).rejects.toThrow(
      "http_503",
    );
    expect(tokenManager.hasRefreshTokenOnThisDevice("ada")).toBe(true);
  });
});

function setup(...responses: JsonHttpResponse[]) {
  const { sent } = answerPostsWith(...responses);
  const secrets = new InMemorySecretStorage();
  const onRefreshTokenRevoked = vi.fn();
  const tokenManager = new GoogleAuthTokenManager({
    tokenClient: new GoogleTokenClient({
      tokenEndpointUrl: "https://auth.example/token",
    }),
    refreshTokenStore: new GoogleRefreshTokenStore(secrets),
  });
  tokenManager.onRefreshTokenRevoked(onRefreshTokenRevoked);
  return { tokenManager, sent, secrets, onRefreshTokenRevoked };
}

function tokenResponse(accessToken: string): JsonHttpResponse {
  return { status: 200, json: { access_token: accessToken, expires_in: 3600 } };
}
