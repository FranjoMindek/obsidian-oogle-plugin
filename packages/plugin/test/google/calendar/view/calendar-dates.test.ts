import { describe, expect, it } from "vitest";
import {
  addMonths,
  dateFromDayKey,
  dayKey,
  monthGridDays,
  shiftDate,
  startOfWeek,
  visibleDays,
  weekdayOrder,
} from "../../../../src/google/calendar/view/calendar-dates.ts";

describe("calendar dates", () => {
  it("round trips day keys", () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(dateFromDayKey("2026-01-05")).toEqual(new Date(2026, 0, 5));
    expect(dateFromDayKey("2026-01-05T10:00")).toBeUndefined();
  });

  it("starts weeks on the given weekday", () => {
    const sunday = new Date(2026, 10, 29);
    expect(dayKey(startOfWeek(sunday, 1))).toBe("2026-11-23");
    expect(dayKey(startOfWeek(sunday, 0))).toBe("2026-11-29");
  });

  it("keeps the day of month when it can", () => {
    expect(dayKey(addMonths(new Date(2026, 0, 31), 1))).toBe("2026-02-28");
    expect(dayKey(addMonths(new Date(2026, 0, 15), -1))).toBe("2025-12-15");
  });

  it("builds a six week month grid", () => {
    const days = monthGridDays(new Date(2026, 10, 15), 1);
    expect(days).toHaveLength(42);
    expect(dayKey(days[0] ?? new Date())).toBe("2026-10-26");
    expect(days.some((day) => dayKey(day) === "2026-11-30")).toBe(true);
  });

  it("shows one day, a week, or the month grid", () => {
    const date = new Date(2026, 10, 30);
    const count = (mode: "day" | "week" | "month") =>
      visibleDays({ mode, date, firstDayOfWeek: 1 }).length;
    expect([count("day"), count("week"), count("month")]).toEqual([1, 7, 42]);
  });

  it("steps by the mode's unit", () => {
    const date = new Date(2026, 10, 30);
    expect(dayKey(shiftDate({ mode: "day", date, direction: 1 }))).toBe(
      "2026-12-01",
    );
    expect(dayKey(shiftDate({ mode: "week", date, direction: -1 }))).toBe(
      "2026-11-23",
    );
    expect(dayKey(shiftDate({ mode: "month", date, direction: 1 }))).toBe(
      "2026-12-30",
    );
  });

  it("orders weekdays from the first day of the week", () => {
    expect(weekdayOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });
});
