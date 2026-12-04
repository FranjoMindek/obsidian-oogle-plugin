import { describe, expect, it } from "vitest";
import type { GoogleCalendarEventTime } from "../../../../src/google/calendar/google-calendar-client.ts";
import {
  describeRepeatRule,
  eventRepeatOf,
  recurrenceWithRule,
  type RepeatRule,
  repeatPresets,
  ruleLineOf,
  shiftRuleDays,
  untilValue,
} from "../../../../src/google/calendar/view/event-recurrence.ts";

/** Tuesday, December 1, 2026. */
const allDayStart: GoogleCalendarEventTime = {
  kind: "all-day",
  day: "2026-12-01",
};
const timedStart: GoogleCalendarEventTime = {
  kind: "timed",
  instant: new Date(2026, 11, 1, 13, 30),
};

const weekly: RepeatRule = {
  frequency: "weekly",
  interval: 1,
  weekdays: [2],
  monthlyOn: "day-of-month",
  end: { kind: "never" },
};

describe("repeatPresets", () => {
  it("offers Google Calendar's choices for the start", () => {
    expect(
      repeatPresets(new Date(2026, 11, 1)).map(({ label }) => label),
    ).toEqual([
      "Daily",
      "Weekly on Tuesday",
      "Monthly on the first Tuesday",
      "Annually on December 1",
      "Every weekday (Monday to Friday)",
    ]);
  });

  it("calls a fifth weekday the last", () => {
    const labels = repeatPresets(new Date(2026, 11, 29)).map(
      ({ label }) => label,
    );
    expect(labels).toContain("Monthly on the last Tuesday");
  });
});

describe("ruleLineOf", () => {
  it("writes the rules Google Calendar writes", () => {
    const [daily, weeklyOnTuesday, monthly, yearly, weekdays] = repeatPresets(
      new Date(2026, 11, 1),
    ).map(({ rule }) => ruleLineOf(rule, allDayStart));
    expect([daily, weeklyOnTuesday, monthly, yearly, weekdays]).toEqual([
      "RRULE:FREQ=DAILY",
      "RRULE:FREQ=WEEKLY;BYDAY=TU",
      "RRULE:FREQ=MONTHLY;BYDAY=1TU",
      "RRULE:FREQ=YEARLY",
      "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
    ]);
  });

  it("writes intervals and ends", () => {
    expect(
      ruleLineOf(
        {
          ...weekly,
          interval: 2,
          weekdays: [3, 1],
          end: { kind: "after", count: 5 },
        },
        allDayStart,
      ),
    ).toBe("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5");
    expect(
      ruleLineOf(
        { ...weekly, end: { kind: "on", day: "2027-03-02" } },
        allDayStart,
      ),
    ).toBe("RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270302");
  });

  it("ends timed events at the end of the local day, in UTC", () => {
    const endOfDay = new Date(2027, 2, 2, 23, 59, 59);
    const expected = endOfDay.toISOString().replace(/[-:]|\.\d{3}/g, "");
    expect(untilValue("2027-03-02", false)).toBe(expected);
    expect(
      ruleLineOf(
        { ...weekly, end: { kind: "on", day: "2027-03-02" } },
        timedStart,
      ),
    ).toBe(`RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=${expected}`);
  });
});

describe("eventRepeatOf", () => {
  it("reads what it writes", () => {
    const rule: RepeatRule = {
      ...weekly,
      interval: 3,
      weekdays: [1, 3, 5],
      end: { kind: "on", day: "2027-03-02" },
    };
    expect(eventRepeatOf([ruleLineOf(rule, allDayStart)])).toEqual({
      kind: "rule",
      rule,
    });
  });

  it("reads UTC ends as local days", () => {
    const until = untilValue("2027-03-02", false);
    expect(eventRepeatOf([`RRULE:FREQ=DAILY;UNTIL=${until}`])).toMatchObject({
      rule: { end: { kind: "on", day: "2027-03-02" } },
    });
  });

  it("reads monthly rules by day and by weekday", () => {
    expect(eventRepeatOf(["RRULE:FREQ=MONTHLY;BYMONTHDAY=1"])).toMatchObject({
      rule: { monthlyOn: "day-of-month" },
    });
    expect(eventRepeatOf(["RRULE:FREQ=MONTHLY;BYDAY=-1FR"])).toMatchObject({
      rule: { monthlyOn: "weekday" },
    });
  });

  it("leaves rules it can't edit to Google", () => {
    expect(eventRepeatOf([])).toEqual({ kind: "none" });
    expect(
      eventRepeatOf(["RRULE:FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=-1"]),
    ).toEqual({ kind: "other" });
    expect(eventRepeatOf(["RRULE:FREQ=HOURLY"])).toEqual({ kind: "other" });
    expect(eventRepeatOf(["RDATE:20261224"])).toEqual({ kind: "other" });
  });
});

describe("recurrenceWithRule", () => {
  it("replaces the rule and keeps exceptions", () => {
    expect(
      recurrenceWithRule({
        recurrence: ["EXDATE;VALUE=DATE:20261208", "RRULE:FREQ=DAILY"],
        rule: weekly,
        start: allDayStart,
      }),
    ).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=TU", "EXDATE;VALUE=DATE:20261208"]);
  });

  it("stops repeating without a rule", () => {
    expect(
      recurrenceWithRule({
        recurrence: ["RRULE:FREQ=DAILY"],
        rule: undefined,
        start: allDayStart,
      }),
    ).toEqual([]);
  });
});

describe("describeRepeatRule", () => {
  it("uses the preset's name when there is one", () => {
    expect(describeRepeatRule(weekly, allDayStart)).toBe("Weekly on Tuesday");
  });

  it("describes other rules", () => {
    expect(
      describeRepeatRule(
        {
          ...weekly,
          interval: 2,
          weekdays: [1, 3],
          end: { kind: "on", day: "2027-03-02" },
        },
        allDayStart,
      ),
    ).toBe("Every 2 weeks on Mon, Wed, until Mar 2, 2027");
    expect(
      describeRepeatRule(
        {
          ...weekly,
          frequency: "monthly",
          weekdays: [],
          end: { kind: "after", count: 13 },
        },
        allDayStart,
      ),
    ).toBe("Monthly on day 1, 13 times");
  });
});

describe("shiftRuleDays", () => {
  it("moves weekly days with the event", () => {
    expect(shiftRuleDays({ ...weekly, weekdays: [1, 3] }, 1).weekdays).toEqual([
      2, 4,
    ]);
    expect(shiftRuleDays({ ...weekly, weekdays: [0] }, -1).weekdays).toEqual([
      6,
    ]);
  });
});
