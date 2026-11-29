import { describe, expect, it } from "vitest";
import { parseGoogleAccountSettings } from "../../../src/google/accounts/google-account.ts";

describe("parseGoogleAccountSettings", () => {
  it("drops malformed accounts and defaults scopes", () => {
    const parsed = parseGoogleAccountSettings({
      accounts: [
        { id: "a", email: "a@example.com" },
        { id: 1, email: "b@example.com" },
        null,
        { id: "c", email: "c@example.com", grantedScopes: ["openid", 3] },
      ],
    });
    expect(parsed.accounts).toEqual([
      { id: "a", email: "a@example.com", grantedScopes: [] },
      { id: "c", email: "c@example.com", grantedScopes: ["openid"] },
    ]);
  });

  it("treats a non array as no accounts", () => {
    expect(parseGoogleAccountSettings({ accounts: "x" }).accounts).toEqual([]);
  });
});
