import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { debouncePerKey } from "../../src/shared/debounce-per-key.ts";

describe("debouncePerKey", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Tests run in Node, where `window` doesn't exist.
    vi.stubGlobal("window", globalThis);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("calls once per key after it went quiet", () => {
    const callback = vi.fn();
    const debounced = debouncePerKey({ callback, waitMs: 100 });

    debounced.call("a");
    vi.advanceTimersByTime(60);
    debounced.call("a");
    debounced.call("b");
    vi.advanceTimersByTime(60);
    expect(callback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(40);
    expect(callback.mock.calls).toEqual([["a"], ["b"]]);
  });

  it("cancels pending calls", () => {
    const callback = vi.fn();
    const debounced = debouncePerKey({ callback, waitMs: 100 });
    debounced.call("a");
    debounced.cancelAll();
    vi.advanceTimersByTime(100);
    expect(callback).not.toHaveBeenCalled();
  });
});
