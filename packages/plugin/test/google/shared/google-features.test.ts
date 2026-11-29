import { describe, expect, it } from "vitest";
import {
  GOOGLE_FEATURE_SCOPES,
  featuresFullyGrantedByScopes,
  scopesToRequestForFeatures,
} from "../../../src/google/google-features.ts";

describe("scopesToRequestForFeatures", () => {
  it("always asks for identity", () => {
    expect(scopesToRequestForFeatures([])).toEqual(["openid", "email"]);
  });

  it("adds each feature's scopes", () => {
    expect(scopesToRequestForFeatures(["tasks", "drive"])).toEqual([
      "openid",
      "email",
      ...GOOGLE_FEATURE_SCOPES.tasks,
      ...GOOGLE_FEATURE_SCOPES.drive,
    ]);
  });
});

describe("featuresFullyGrantedByScopes", () => {
  it("needs every scope of a feature", () => {
    const [eventsScope] = GOOGLE_FEATURE_SCOPES.calendar;
    expect(
      featuresFullyGrantedByScopes([
        ...GOOGLE_FEATURE_SCOPES.tasks,
        eventsScope ?? "",
      ]),
    ).toEqual(["tasks"]);
  });
});
