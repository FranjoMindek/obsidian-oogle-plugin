import { createEffect, For, Show } from "solid-js";
import { useCalendar } from "../calendar-context.ts";
import type { ViewEvent } from "../calendar-events.ts";
import {
  dateOfTime,
  describeRepeatRule,
  eventRepeatOf,
  isSameRule,
  recurrenceWithRule,
  type RepeatRule,
  repeatPresets,
} from "../event-recurrence.ts";
import { isOccurrence } from "../recurring-event-changes.ts";
import { IconRow } from "./details-parts.tsx";

/**
 * Google Calendar's repeat picker: quick choices for the event's start, its
 * current rule when it isn't one of them, and **Custom…**.
 */
export function RepeatRow(props: { viewEvent: ViewEvent; readOnly: boolean }) {
  const calendar = useCalendar();
  const event = () => props.viewEvent.event;
  createEffect(
    () => props.viewEvent,
    (viewEvent) => {
      if (isOccurrence(viewEvent.event)) calendar.actions.loadSeries(viewEvent);
    },
  );

  /** An occurrence repeats as its series; `undefined` while that loads. */
  const recurrence = (): string[] | undefined =>
    isOccurrence(event())
      ? calendar.seriesOf(props.viewEvent)?.recurrence
      : event().recurrence;
  const presets = () => repeatPresets(dateOfTime(event().start));
  const choice = (): Choice => {
    const current = recurrence();
    if (!current) return { value: "loading", label: "Repeats" };
    const repeat = eventRepeatOf(current);
    if (repeat.kind === "none") return NO_REPEAT;
    if (repeat.kind === "other") {
      return { value: "current", label: "Custom rule" };
    }
    const presetIndex = presets().findIndex(({ rule }) =>
      isSameRule(rule, repeat.rule, event().start),
    );
    return presetIndex === -1
      ? {
          value: "current",
          label: describeRepeatRule(repeat.rule, event().start),
        }
      : {
          value: `preset-${presetIndex}`,
          label: presets()[presetIndex]?.label ?? "",
        };
  };
  const apply = (rule: RepeatRule | undefined) =>
    calendar.actions.updateEvent(props.viewEvent, {
      recurrence: recurrenceWithRule({
        recurrence: recurrence() ?? [],
        rule,
        start: event().start,
      }),
    });

  return (
    <IconRow icon="repeat">
      <Show
        when={!props.readOnly}
        fallback={<span class="oogle-details-list">{choice().label}</span>}
      >
        <select
          class={["dropdown", "oogle-details-repeat-select"]}
          aria-label="Repeat"
          disabled={choice().value === "loading"}
          onChange={(changeEvent) => {
            const selectEl = changeEvent.currentTarget;
            const value = selectEl.value;
            // Shows the saved rule until the change lands, or if cancelled.
            selectEl.value = choice().value;
            if (value === "custom") {
              calendar.actions.chooseCustomRepeat(
                props.viewEvent,
                recurrence() ?? [],
              );
            } else if (value === NO_REPEAT.value) {
              apply(undefined);
            } else if (value.startsWith("preset-")) {
              apply(presets()[Number(value.slice("preset-".length))]?.rule);
            }
          }}
        >
          <Show
            when={choice().value === "current" || choice().value === "loading"}
          >
            <option value={choice().value} selected>
              {choice().label}
            </option>
          </Show>
          <option
            value={NO_REPEAT.value}
            selected={choice().value === NO_REPEAT.value}
          >
            {NO_REPEAT.label}
          </option>
          <For each={presets()}>
            {(preset, index) => (
              <option
                value={`preset-${index()}`}
                selected={choice().value === `preset-${index()}`}
              >
                {preset.label}
              </option>
            )}
          </For>
          <option value="custom">Custom…</option>
        </select>
      </Show>
    </IconRow>
  );
}

interface Choice {
  value: string;
  label: string;
}

const NO_REPEAT: Choice = { value: "none", label: "Does not repeat" };
