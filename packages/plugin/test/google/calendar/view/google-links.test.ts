import { describe, expect, it } from "vitest";
import { withGoogleAccount } from "../../../../src/google/calendar/view/google-links.ts";

describe("withGoogleAccount", () => {
  it("adds the account to the link", () => {
    expect(
      withGoogleAccount(
        "https://www.google.com/calendar/event?eid=abc",
        "ada@example.com",
      ),
    ).toBe(
      "https://www.google.com/calendar/event?eid=abc&authuser=ada%40example.com",
    );
  });

  it("leaves links it can't read alone", () => {
    expect(withGoogleAccount("not a url", "ada@example.com")).toBe("not a url");
  });
});
