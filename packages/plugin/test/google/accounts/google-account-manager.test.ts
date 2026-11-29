import { handleRequest as authWorker } from "@oogle/auth-worker/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoogleAccountManager } from "../../../src/google/accounts/google-account-manager.ts";
import type { GoogleAccountSettings } from "../../../src/google/accounts/google-account.ts";
import type { GoogleOAuthConfig } from "../../../src/google/auth/google-oauth-config.ts";
import { GoogleSignInFlow } from "../../../src/google/auth/sign-in/google-sign-in-flow.ts";
import { GoogleAuthTokenManager } from "../../../src/google/auth/tokens/google-auth-token-manager.ts";
import { GoogleTokenClient } from "../../../src/google/auth/tokens/google-token-client.ts";
import { GoogleRefreshTokenStore } from "../../../src/google/auth/tokens/refresh-token-store.ts";
import { GOOGLE_FEATURE_SCOPES } from "../../../src/google/google-features.ts";
import { GOOGLE_REVOKE_URL } from "../../../src/google/google-urls.ts";
import type { PostUrlEncodedForm } from "../../../src/shared/types.ts";
import { InMemorySecretStorage } from "../auth/fakes.ts";
import {
  type ConsentChoice,
  STUB_CLIENT_SECRET,
  StubGoogle,
} from "./stub-google.ts";

/**
 * Runs the whole flow in process: plugin, auth worker and a stub Google.
 * The "browser" approves the consent screen and follows the redirects.
 */
describe("GoogleAccountManager with the auth worker", () => {
  let google: StubGoogle;
  let opened: string[];
  let notices: string[];
  let accountManager: GoogleAccountManager;
  let secrets: InMemorySecretStorage;

  beforeEach(() => {
    google = new StubGoogle();
    opened = [];
    notices = [];
    secrets = new InMemorySecretStorage();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      expect(input).toBe(GOOGLE_TOKEN_URL);
      return google.token(new URLSearchParams(init?.body as URLSearchParams));
    });
    accountManager = createAccountManager();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("connects an account with the picked features", async () => {
    await accountManager.connectNewAccount(["tasks"]);
    await approveInBrowser({ email: "ada@example.com" });

    const [account] = accountManager.connectedAccounts;
    expect(account?.email).toBe("ada@example.com");
    expect(account?.grantedScopes).toEqual(
      expect.arrayContaining([...GOOGLE_FEATURE_SCOPES.tasks]),
    );
    expect(accountManager.isSignedInOnThisDevice(account?.id ?? "")).toBe(true);
    expect(notices).toEqual(["Connected ada@example.com."]);
    await expect(
      accountManager.getValidAccessToken(account?.id ?? ""),
    ).resolves.toMatch(/^access-/);
  });

  it("adds a feature later and keeps the earlier ones", async () => {
    await accountManager.connectNewAccount(["tasks"]);
    await approveInBrowser({ email: "ada@example.com" });
    const account = accountManager.connectedAccounts[0];
    if (!account) throw new Error("not connected");

    await accountManager.requestFeatureAccess(account, "calendar");
    await approveInBrowser({ email: "ada@example.com" });

    expect(accountManager.connectedAccounts).toHaveLength(1);
    expect(accountManager.connectedAccounts[0]?.grantedScopes).toEqual(
      expect.arrayContaining([
        ...GOOGLE_FEATURE_SCOPES.tasks,
        ...GOOGLE_FEATURE_SCOPES.calendar,
      ]),
    );
    expect(notices.at(-1)).toBe("Updated ada@example.com.");
  });

  it("reports features the user unticked", async () => {
    await accountManager.connectNewAccount(["tasks", "calendar"]);
    await approveInBrowser({
      email: "ada@example.com",
      untick: GOOGLE_FEATURE_SCOPES.calendar,
    });
    expect(notices).toEqual([
      "Connected ada@example.com. Access to Calendar wasn't granted.",
    ]);
  });

  it("keeps several accounts apart", async () => {
    await accountManager.connectNewAccount([]);
    await approveInBrowser({ email: "ada@example.com" });
    await accountManager.connectNewAccount([]);
    await approveInBrowser({ email: "bob@example.com" });

    expect(accountManager.connectedAccounts.map(({ email }) => email)).toEqual([
      "ada@example.com",
      "bob@example.com",
    ]);
  });

  it("reports a cancelled sign in", async () => {
    await accountManager.connectNewAccount(["tasks"]);
    await approveInBrowser({ email: "ada@example.com", deny: true });
    expect(accountManager.connectedAccounts).toEqual([]);
    expect(notices).toEqual(["Google sign in was cancelled."]);
  });

  it("disconnects by revoking at Google", async () => {
    await accountManager.connectNewAccount(["tasks"]);
    await approveInBrowser({ email: "ada@example.com" });
    const account = accountManager.connectedAccounts[0];
    if (!account) throw new Error("not connected");
    const refreshToken =
      new GoogleRefreshTokenStore(secrets).getRefreshToken(account.id) ?? "";

    await accountManager.disconnectAccount(account.id);

    expect(accountManager.connectedAccounts).toEqual([]);
    expect(accountManager.isSignedInOnThisDevice(account.id)).toBe(false);
    const refresh = await google.token(
      new URLSearchParams({
        client_secret: STUB_CLIENT_SECRET,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
    );
    expect(await refresh.json()).toEqual({ error: "invalid_grant" });
  });

  it("asks a synced account to sign in on this device", async () => {
    await accountManager.connectNewAccount([]);
    await approveInBrowser({ email: "ada@example.com" });
    const account = accountManager.connectedAccounts[0];
    if (!account) throw new Error("not connected");

    const otherDevice = createAccountManager(
      { accounts: [account] },
      new InMemorySecretStorage(),
    );
    expect(otherDevice.isSignedInOnThisDevice(account.id)).toBe(false);
  });

  function createAccountManager(
    settings: GoogleAccountSettings = { accounts: [] },
    deviceSecrets = secrets,
  ): GoogleAccountManager {
    const tokenClient = new GoogleTokenClient({
      tokenEndpointUrl: `${AUTH}/token`,
      postUrlEncodedForm: inProcessPost,
    });
    return new GoogleAccountManager({
      settings,
      signInFlow: new GoogleSignInFlow({
        config: CONFIG,
        tokenClient,
        openUrlInSystemBrowser: (url) => opened.push(url),
      }),
      authTokenManager: new GoogleAuthTokenManager({
        tokenClient,
        refreshTokenStore: new GoogleRefreshTokenStore(deviceSecrets),
      }),
      saveSettings: () => Promise.resolve(),
      showNotice: (message) => notices.push(message),
    });
  }

  /** Stands in for `requestUrl`, routing to the in process servers. */
  const inProcessPost: PostUrlEncodedForm = async (url, body) => {
    const response =
      url === GOOGLE_REVOKE_URL
        ? google.revoke(body.get("token") ?? "")
        : await authWorker(
            new Request(url, {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body,
            }),
            {
              GOOGLE_CLIENT_ID: CONFIG.googleClientId,
              GOOGLE_CLIENT_SECRET: STUB_CLIENT_SECRET,
            },
          );
    const text = await response.text();
    return {
      status: response.status,
      json: text ? JSON.parse(text) : undefined,
    };
  };

  async function approveInBrowser(choice: ConsentChoice): Promise<void> {
    const googleRedirect = google.consent(
      new URL(opened.shift() ?? ""),
      choice,
    );
    const callbackPage = await authWorker(new Request(googleRedirect), {
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
    });
    const obsidianUrl = /href="(obsidian:[^"]+)"/
      .exec(await callbackPage.text())?.[1]
      ?.replaceAll("&amp;", "&");
    const params = Object.fromEntries(new URL(obsidianUrl ?? "").searchParams);
    await accountManager.completeSignInFromCallback(params);
  }
});

const AUTH = "http://auth.test";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const CONFIG: GoogleOAuthConfig = {
  googleClientId: "client-id",
  oauthClientUrl: AUTH,
};
