import { describe, expect, it } from "vitest";
import {
  decodeBase64Url,
  encodeBase64Url,
} from "../../src/shared/base64url.ts";

describe("base64url", () => {
  it("round trips bytes that use the URL safe characters", () => {
    const bytes = new Uint8Array([0, 251, 255, 62, 63]);
    expect(decodeBase64Url(encodeBase64Url(bytes))).toEqual(bytes);
  });
});
