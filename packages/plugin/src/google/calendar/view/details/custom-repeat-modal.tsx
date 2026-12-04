import { render } from "@solidjs/web";
import { type App, Modal } from "obsidian";
import { createSignal, For, Show, untrack } from "solid-js";
import type { GoogleCalendarEventTime } from "../../google-calendar-client.ts";
import {
  addMonths,
  dayKey,
  weekdayOrder,
  type WeekdayIndex,
} from "../calendar-dates.ts";
import { localeFirstDayOfWeek, minWeekdayNames } from "../calendar-format.ts";
import {
  dateOfTime,
  type RepeatEnd,
  type RepeatFrequency,
  type RepeatRule,
  repeatPresets,
} from "../event-recurrence.ts";
import { ariaBoolean } from "../ui.tsx";

/**
 * Google Calendar's **Custom recurrence**: every N days, weeks, months or
 * years, on which weekdays, and until when. `undefined` when cancelled.
 */
export function openCustomRepeatModal(
  app: App,
  {
    initial,
    start,
  }: {
    /** The current rule, else it starts as weekly on the start's day. */
    initial: RepeatRule | undefined;
    start: GoogleCalendarEventTime;
  },
): Promise<RepeatRule | undefined> {
  return new Promise((resolve) => {
    new CustomRepeatModal(app, { initial, start, resolve }).open();
  });
}

class CustomRepeatModal extends Modal {
  private readonly initial: RepeatRule | undefined;
  private readonly start: GoogleCalendarEventTime;
  private readonly resolve: (rule: RepeatRule | undefined) => void;
  private chosen: RepeatRule | undefined;
  private dispose: (() => void) | undefined;

  constructor(
    app: App,
    {
      initial,
      start,
      resolve,
    }: {
      initial: RepeatRule | undefined;
      start: GoogleCalendarEventTime;
      resolve: (rule: RepeatRule | undefined) => void;
    },
  ) {
    super(app);
    this.initial = initial;
    this.start = start;
    this.resolve = resolve;
  }

  override onOpen(): void {
    this.setTitle("Custom repeat");
    this.modalEl.addClass("oogle-custom-repeat-modal");
    this.dispose = render(
      () => (
        <CustomRepeatForm
          initial={this.initial}
          start={this.start}
          onDone={(rule) => {
            this.chosen = rule;
            this.close();
          }}
          onCancel={() => this.close()}
        />
      ),
      this.contentEl,
    );
  }

  override onClose(): void {
    this.dispose?.();
    this.contentEl.empty();
    this.resolve(this.chosen);
  }
}

function CustomRepeatForm(props: {
  initial: RepeatRule | undefined;
  start: GoogleCalendarEventTime;
  onDone: (rule: RepeatRule) => void;
  onCancel: () => void;
}) {
  // The form starts from these once; later edits live in its signals.
  const { startDate, initial } = untrack(() => ({
    startDate: dateOfTime(props.start),
    initial: props.initial,
  }));
  const startWeekday = startDate.getDay() as WeekdayIndex;
  const [frequency, setFrequency] = createSignal<RepeatFrequency>(
    initial?.frequency ?? "weekly",
  );
  const [repeatInterval, setRepeatInterval] = createSignal(
    initial?.interval ?? 1,
  );
  const [weekdays, setWeekdays] = createSignal<WeekdayIndex[]>(
    initial?.weekdays.length ? initial.weekdays : [startWeekday],
  );
  const [monthlyOn, setMonthlyOn] = createSignal(
    initial?.monthlyOn ?? "day-of-month",
  );
  const [endKind, setEndKind] = createSignal<RepeatEnd["kind"]>(
    initial?.end.kind ?? "never",
  );
  const [endDay, setEndDay] = createSignal(
    initial?.end.kind === "on"
      ? initial.end.day
      : dayKey(addMonths(startDate, 3)),
  );
  const [endCount, setEndCount] = createSignal(
    initial?.end.kind === "after" ? initial.end.count : 13,
  );
  const weekdayNames = minWeekdayNames();
  const monthlyWeekdayLabel =
    repeatPresets(startDate).find(({ rule }) => rule.frequency === "monthly")
      ?.label ?? "Monthly on the same weekday";

  const toggleWeekday = (day: WeekdayIndex) =>
    setWeekdays((days) =>
      days.includes(day)
        ? days.length > 1
          ? days.filter((existing) => existing !== day)
          : days
        : [...days, day],
    );
  const rule = (): RepeatRule => ({
    frequency: frequency(),
    interval: repeatInterval(),
    weekdays: frequency() === "weekly" ? weekdays() : [],
    monthlyOn: monthlyOn(),
    end:
      endKind() === "on"
        ? { kind: "on", day: endDay() }
        : endKind() === "after"
          ? { kind: "after", count: endCount() }
          : { kind: "never" },
  });
  const unit = (name: string) => (repeatInterval() === 1 ? name : `${name}s`);

  return (
    <div class="oogle-custom-repeat">
      <div class="oogle-custom-repeat-row">
        <span>Repeat every</span>
        <input
          type="number"
          min="1"
          class="oogle-custom-repeat-number"
          aria-label="Interval"
          value={repeatInterval()}
          onInput={(inputEvent) =>
            setRepeatInterval(
              Math.max(
                1,
                Math.floor(Number(inputEvent.currentTarget.value)) || 1,
              ),
            )
          }
        />
        <select
          class="dropdown"
          aria-label="Unit"
          onChange={(changeEvent) =>
            setFrequency(changeEvent.currentTarget.value as RepeatFrequency)
          }
        >
          <For each={FREQUENCY_UNITS}>
            {([value, name]) => (
              <option value={value} selected={value === frequency()}>
                {unit(name)}
              </option>
            )}
          </For>
        </select>
      </div>

      <Show when={frequency() === "weekly"}>
        <div class="oogle-custom-repeat-label">Repeat on</div>
        <div class="oogle-custom-repeat-weekdays" role="group">
          <For each={weekdayOrder(localeFirstDayOfWeek())}>
            {(day) => (
              <button
                type="button"
                class={[
                  "oogle-custom-repeat-weekday",
                  { "is-active": weekdays().includes(day) },
                ]}
                aria-pressed={ariaBoolean(weekdays().includes(day))}
                onClick={() => toggleWeekday(day)}
              >
                {weekdayNames[day]}
              </button>
            )}
          </For>
        </div>
      </Show>

      <Show when={frequency() === "monthly"}>
        <select
          class={["dropdown", "oogle-custom-repeat-monthly"]}
          aria-label="Monthly on"
          onChange={(changeEvent) =>
            setMonthlyOn(
              changeEvent.currentTarget.value as RepeatRule["monthlyOn"],
            )
          }
        >
          <option
            value="day-of-month"
            selected={monthlyOn() === "day-of-month"}
          >
            {`Monthly on day ${startDate.getDate()}`}
          </option>
          <option value="weekday" selected={monthlyOn() === "weekday"}>
            {monthlyWeekdayLabel}
          </option>
        </select>
      </Show>

      <div class="oogle-custom-repeat-label">Ends</div>
      <div class="oogle-custom-repeat-ends" role="radiogroup" aria-label="Ends">
        <label class="oogle-confirm-checkbox">
          <input
            type="radio"
            name="oogle-repeat-end"
            checked={endKind() === "never"}
            onChange={() => setEndKind("never")}
          />
          Never
        </label>
        <label class="oogle-confirm-checkbox">
          <input
            type="radio"
            name="oogle-repeat-end"
            checked={endKind() === "on"}
            onChange={() => setEndKind("on")}
          />
          On
          <input
            type="date"
            aria-label="End date"
            value={endDay()}
            disabled={endKind() !== "on"}
            onChange={(changeEvent) => {
              const value = changeEvent.currentTarget.value;
              if (value) setEndDay(value);
            }}
          />
        </label>
        <label class="oogle-confirm-checkbox">
          <input
            type="radio"
            name="oogle-repeat-end"
            checked={endKind() === "after"}
            onChange={() => setEndKind("after")}
          />
          After
          <input
            type="number"
            min="1"
            class="oogle-custom-repeat-number"
            aria-label="Occurrences"
            value={endCount()}
            disabled={endKind() !== "after"}
            onInput={(inputEvent) =>
              setEndCount(
                Math.max(
                  1,
                  Math.floor(Number(inputEvent.currentTarget.value)) || 1,
                ),
              )
            }
          />
          {endCount() === 1 ? "occurrence" : "occurrences"}
        </label>
      </div>

      <div class="modal-button-container">
        <button type="button" onClick={() => props.onCancel()}>
          Cancel
        </button>
        <button
          type="button"
          class="mod-cta"
          onClick={() => props.onDone(rule())}
        >
          Done
        </button>
      </div>
    </div>
  );
}

const FREQUENCY_UNITS: [RepeatFrequency, string][] = [
  ["daily", "day"],
  ["weekly", "week"],
  ["monthly", "month"],
  ["yearly", "year"],
];
