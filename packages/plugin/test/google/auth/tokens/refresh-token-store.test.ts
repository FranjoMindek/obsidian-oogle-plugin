import { describe, expect, it } from "vitest";
import {
  GoogleRefreshTokenStore,
  refreshTokenSecretId,
} from "../../../../src/google/auth/tokens/refresh-token-store.ts";
import { InMemorySecretStorage } from "../fakes.ts";

describe("RefreshTokenStore", () => {
  it("stores, reads and clears per account", () => {
    const store = new GoogleRefreshTokenStore(new InMemorySecretStorage());
    store.saveRefreshToken("123", "r1");
    expect(store.getRefreshToken("123")).toBe("r1");
    store.clearRefreshToken("123");
    expect(store.getRefreshToken("123")).toBeNull();
  });

  it("builds ids secret storage accepts", () => {
    expect(refreshTokenSecretId("1234567890")).toBe(
      "oogle-google-refresh-1234567890",
    );
    expect(refreshTokenSecretId("Odd_Id")).toMatch(/^[a-z0-9-]+$/);
  });
});
