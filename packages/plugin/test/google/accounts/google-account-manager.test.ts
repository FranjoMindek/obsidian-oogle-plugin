import { handleRequest as authWorker } from "@oogle/auth-worker/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GoogleAccountSettings } from "../../../src/google/accounts/google-account.ts";
import { GoogleAccountManager } from "../../../src/google/accounts/google-account-manager.ts";
import type { GoogleOAuthConfig } from "../../../src/google/auth/google-oauth-config.ts";
import { GOOGLE_FEATURE_SCOPES } from "../../../src/google/google-features.ts";
import { GOOGLE_REVOKE_URL } from "../../../src/google/google-urls.ts";
import type { HttpClient } from "../../../src/shared/types.ts";
import {
  InMemorySecretStorage,
  urlsOpenedInSystemBrowser,
} from "../auth/fakes.ts";
import { FakeHttpClient, formFieldsOf } from "../fake-http-client.ts";
import {
  type ConsentChoice,
  STUB_CLIENT_SECRET,
  StubGoogle,
} from "./stub-google.ts";

vi.mock("../../../src/obsidian/browser.ts");

/**
 * Runs the whole flow in process: plugin, auth worker and a stub Google.
 * The "browser" approves the consent screen and follows the redirects.
 */
describe("GoogleAccountManager with the auth worker", () => {
  let google: StubGoogle;
  let notices: string[];
  let settings: GoogleAccountSettings;
  let secrets: InMemorySecretStorage;
  let fake: FakeHttpClient;
  let googleAccountManager: GoogleAccountManager;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(START);
    google = new StubGoogle();
    notices = [];
    settings = { accounts: [] };
    secrets = new InMemorySecretStorage();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      expect(input).toBe(GOOGLE_TOKEN_URL);
      return google.token(new URLSearchParams(init?.body as URLSearchParams));
    });
    fake = new FakeHttpClient().handle(inProcessServers);
    googleAccountManager = createGoogleAccountManager();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("connecting", () => {
    it("connects an account with the picked features", async () => {
      await googleAccountManager.connectAccount(["tasks"]);
      await approveInBrowser({ email: "ada@example.com" });

      expect(googleAccountManager.connectedAccounts).toEqual([
        {
          id: "sub-ada@example.com",
          email: "ada@example.com",
          signedInOnThisDevice: true,
          access: {
            tasks: "ready",
            calendar: "not-granted",
            drive: "not-granted",
          },
        },
      ]);
      expect(notices).toEqual(["Connected ada@example.com."]);
      expect([...secrets.secrets.keys()]).toEqual([
        expect.stringMatching(/^[a-z0-9-]+$/),
      ]);
    });

    it("adds a feature later and keeps the earlier ones", async () => {
      const id = await connectAda(["tasks"]);

      await googleAccountManager.requestAdditionalFeature(id, "calendar");
      await approveInBrowser({ email: "ada@example.com" });

      expect(googleAccountManager.connectedAccounts).toHaveLength(1);
      expect(googleAccountManager.connectedAccounts[0]?.access).toMatchObject({
        tasks: "ready",
        calendar: "ready",
      });
      expect(notices.at(-1)).toBe("Updated ada@example.com.");
    });

    it("reports features the user unticked", async () => {
      await googleAccountManager.connectAccount(["tasks", "calendar"]);
      await approveInBrowser({
        email: "ada@example.com",
        untick: GOOGLE_FEATURE_SCOPES.calendar,
      });
      expect(notices).toEqual([
        "Connected ada@example.com. Access to Calendar wasn't granted.",
      ]);
    });

    it("keeps several accounts apart", async () => {
      await googleAccountManager.connectAccount([]);
      await approveInBrowser({ email: "ada@example.com" });
      await googleAccountManager.connectAccount([]);
      await approveInBrowser({ email: "bob@example.com" });

      expect(
        googleAccountManager.connectedAccounts.map(({ email }) => email),
      ).toEqual(["ada@example.com", "bob@example.com"]);
    });

    it("tells listeners", async () => {
      const onAccountsChanged = vi.fn();
      googleAccountManager.onAccountsChanged(onAccountsChanged);
      await connectAda(["tasks"]);
      expect(onAccountsChanged).toHaveBeenCalledOnce();
    });

    it("reports a cancelled sign in", async () => {
      await googleAccountManager.connectAccount(["tasks"]);
      await approveInBrowser({ email: "ada@example.com", deny: true });
      expect(googleAccountManager.connectedAccounts).toEqual([]);
      expect(notices).toEqual(["Google sign in was cancelled."]);
    });

    it("accepts a sign in callback only once", async () => {
      await googleAccountManager.connectAccount([]);
      const callback = await approveInBrowser({ email: "ada@example.com" });
      await googleAccountManager.handleSignInCallback(callback);
      expect(notices.at(-1)).toBe("Google sign in expired. Try again.");
    });

    it("rejects a sign in finished after ten minutes", async () => {
      await googleAccountManager.connectAccount([]);
      vi.setSystemTime(START + 11 * 60_000);
      await approveInBrowser({ email: "ada@example.com" });
      expect(googleAccountManager.connectedAccounts).toEqual([]);
      expect(notices).toEqual(["Google sign in expired. Try again."]);
    });

    it("fails without a refresh token on this device", async () => {
      google.issueRefreshTokens = false;
      await googleAccountManager.connectAccount(["tasks"]);
      await approveInBrowser({ email: "ada@example.com" });
      expect(googleAccountManager.connectedAccounts).toEqual([]);
      expect(notices).toEqual(["Google sign in failed. Try again."]);
    });

    it("doesn't start when this build has no client id", async () => {
      const opened = urlsOpenedInSystemBrowser().length;
      const unconfigured = createGoogleAccountManager({
        oauthConfig: { ...CONFIG, googleClientId: "" },
      });
      await unconfigured.connectAccount(["tasks"]);
      expect(urlsOpenedInSystemBrowser()).toHaveLength(opened);
      expect(notices).toEqual([
        "Google sign in isn't set up in this build of Oogle.",
      ]);
    });
  });

  describe("accountsWithAccessTo", () => {
    it("has only accounts that granted the feature", async () => {
      await connectAda(["tasks"]);
      expect(
        googleAccountManager
          .accountsWithAccessTo("tasks")
          .map(({ email }) => email),
      ).toEqual(["ada@example.com"]);
      expect(googleAccountManager.accountsWithAccessTo("calendar")).toEqual([]);
    });

    it("sends the account's access token without refreshing a fresh one", async () => {
      await connectAda(["tasks"]);
      const [account] = googleAccountManager.accountsWithAccessTo("tasks");
      fake.get(TASKS_URL, { status: 200, json: {} });

      await account?.http({ url: TASKS_URL });

      expect(fake.requests.at(-1)?.accessToken).toMatch(/^access-/);
      expect(refreshRequestCount()).toBe(0);
    });

    it("leaves out accounts not signed in on this device", async () => {
      const id = await connectAda(["tasks"]);
      const otherDevice = createGoogleAccountManager({
        settings: { accounts: [...settings.accounts] },
        secrets: new InMemorySecretStorage(),
      });

      expect(otherDevice.accountsWithAccessTo("tasks")).toEqual([]);
      expect(otherDevice.connectedAccounts[0]).toMatchObject({
        signedInOnThisDevice: false,
        access: { tasks: "sign-in-needed", calendar: "not-granted" },
      });

      await otherDevice.signInAgain(id);
      const consentUrl = new URL(urlsOpenedInSystemBrowser().at(-1) ?? "");
      expect(consentUrl.searchParams.get("login_hint")).toBe("ada@example.com");
      await approveInBrowser({ email: "ada@example.com" }, otherDevice);
      expect(otherDevice.accountsWithAccessTo("tasks")).toHaveLength(1);
    });
  });

  describe("access tokens", () => {
    it("refreshes a token close to expiry once for concurrent requests", async () => {
      await connectAda(["tasks"]);
      const [account] = googleAccountManager.accountsWithAccessTo("tasks");
      fake
        .get(TASKS_URL, { status: 200, json: {} })
        .get(TASKS_URL, { status: 200, json: {} });

      vi.setSystemTime(START + 3_600_000 - 30_000);
      await Promise.all([
        account?.http({ url: TASKS_URL }),
        account?.http({ url: TASKS_URL }),
      ]);

      expect(refreshRequestCount()).toBe(1);
      const [first, second] = fake.requests
        .filter(({ url }) => url === TASKS_URL)
        .map(({ accessToken }) => accessToken);
      expect(first).toBe(second);
    });

    it("signs out on this device when Google revoked access", async () => {
      await connectAda(["tasks"]);
      const [account] = googleAccountManager.accountsWithAccessTo("tasks");
      const onAccountsChanged = vi.fn();
      googleAccountManager.onAccountsChanged(onAccountsChanged);
      google.revoke([...secrets.secrets.values()][0] ?? "");

      vi.setSystemTime(START + 3_600_000);
      await expect(account?.http({ url: TASKS_URL })).rejects.toThrow(
        "sign in",
      );

      expect(googleAccountManager.accountsWithAccessTo("tasks")).toEqual([]);
      expect(googleAccountManager.connectedAccounts[0]?.access.tasks).toBe(
        "sign-in-needed",
      );
      expect(onAccountsChanged).toHaveBeenCalledOnce();
      expect(notices.at(-1)).toBe(
        "Google access for ada@example.com ended. Sign in again in Oogle settings.",
      );
    });

    it("stays signed in when refreshing fails for another reason", async () => {
      await connectAda(["tasks"]);
      const [account] = googleAccountManager.accountsWithAccessTo("tasks");
      fake.respond("POST", `${AUTH}/token`, { status: 503, json: undefined });

      vi.setSystemTime(START + 3_600_000);
      await expect(account?.http({ url: TASKS_URL })).rejects.toThrow(
        "http_503",
      );

      expect(googleAccountManager.accountsWithAccessTo("tasks")).toHaveLength(
        1,
      );
    });
  });

  describe("disconnecting", () => {
    it("revokes at Google and forgets the account", async () => {
      const id = await connectAda(["tasks"]);
      const refreshToken = [...secrets.secrets.values()][0] ?? "";

      await googleAccountManager.disconnectAccount(id);

      expect(googleAccountManager.connectedAccounts).toEqual([]);
      expect([...secrets.secrets.values()]).toEqual([""]);
      const refresh = await google.token(
        new URLSearchParams({
          client_secret: STUB_CLIENT_SECRET,
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }),
      );
      expect(await refresh.json()).toEqual({ error: "invalid_grant" });
    });

    it("deletes tokens on this device even when Google can't be reached", async () => {
      const id = await connectAda(["tasks"]);
      fake.respond("POST", GOOGLE_REVOKE_URL, { status: 503, json: undefined });

      await googleAccountManager.disconnectAccount(id);

      expect(googleAccountManager.connectedAccounts).toEqual([]);
      expect([...secrets.secrets.values()]).toEqual([""]);
      expect(notices.at(-1)).toBe(
        "Couldn't reach Google. Remove Oogle's access in your Google account settings.",
      );
    });
  });

  describe("unknown account ids", () => {
    it.each([
      ["signing in again", () => googleAccountManager.signInAgain("nobody")],
      [
        "requesting a feature",
        () =>
          googleAccountManager.requestAdditionalFeature("nobody", "calendar"),
      ],
      ["disconnecting", () => googleAccountManager.disconnectAccount("nobody")],
    ])("throws when %s", async (_action, act) => {
      await connectAda(["tasks"]);

      await expect(act()).rejects.toThrow("No Google account with id nobody");
      expect(googleAccountManager.connectedAccounts).toHaveLength(1);
    });
  });

  function createGoogleAccountManager({
    settings: accountSettings = settings,
    secrets: deviceSecrets = secrets,
    oauthConfig = CONFIG,
  }: {
    settings?: GoogleAccountSettings;
    secrets?: InMemorySecretStorage;
    oauthConfig?: GoogleOAuthConfig;
  } = {}): GoogleAccountManager {
    return new GoogleAccountManager({
      settings: accountSettings,
      http: fake.http,
      oauthConfig,
      secretStorage: deviceSecrets,
      saveSettings: () => Promise.resolve(),
      showNotice: (message) => notices.push(message),
    });
  }

  /** Connects ada@example.com; returns the account id. */
  async function connectAda(
    features: Parameters<GoogleAccountManager["connectAccount"]>[0],
  ): Promise<string> {
    await googleAccountManager.connectAccount(features);
    await approveInBrowser({ email: "ada@example.com" });
    const id = googleAccountManager.connectedAccounts[0]?.id;
    if (!id) throw new Error("not connected");
    return id;
  }

  function refreshRequestCount(): number {
    return fake.requests.filter(
      (request) => formFieldsOf(request)?.["grant_type"] === "refresh_token",
    ).length;
  }

  /** Stands in for `requestUrl`, routing to the in process servers. */
  const inProcessServers: HttpClient = async ({ url, body }) => {
    const form = body && "form" in body ? body.form : new URLSearchParams();
    const response =
      url === GOOGLE_REVOKE_URL
        ? google.revoke(form.get("token") ?? "")
        : await authWorker(
            new Request(url, {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: form,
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

  /** Approves the last opened consent screen; returns the callback params. */
  async function approveInBrowser(
    choice: ConsentChoice,
    device = googleAccountManager,
  ): Promise<Record<string, string>> {
    const googleRedirect = google.consent(
      new URL(urlsOpenedInSystemBrowser().at(-1) ?? ""),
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
    await device.handleSignInCallback(params);
    return params;
  }
});

const START = Date.UTC(2026, 0, 1);
const AUTH = "http://auth.test";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const TASKS_URL = "https://tasks.googleapis.com/tasks/v1/users/@me/lists";
const CONFIG: GoogleOAuthConfig = {
  googleClientId: "client-id",
  oauthClientUrl: AUTH,
};
