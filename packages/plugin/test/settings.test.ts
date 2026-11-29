import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings } from "../src/settings.ts";

describe("parseSettings", () => {
  it("returns defaults when nothing is stored", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps stored values over defaults", () => {
    const accounts = [
      { id: "a", email: "a@example.com", grantedScopes: ["openid"] },
    ];
    expect(parseSettings({ accounts }).accounts).toEqual(accounts);
  });

  it("does not share default arrays between instances", () => {
    parseSettings(null).accounts.push({
      id: "a",
      email: "a@example.com",
      grantedScopes: [],
    });
    expect(DEFAULT_SETTINGS.accounts).toEqual([]);
  });
});
