import { For, Show } from "solid-js";
import { useCalendar } from "../calendar-context.ts";
import type { ViewEvent } from "../calendar-events.ts";
import {
  effectiveReminders,
  MAX_REMINDERS,
  REMINDER_CHOICES,
  reminderLabel,
  withAddedReminder,
  withoutReminder,
} from "../event-reminders.ts";
import { IconButton } from "../ui.tsx";
import { IconRow } from "./details-parts.tsx";

/** The event's reminders, or the calendar's defaults; editable when allowed. */
export function RemindersSection(props: { viewEvent: ViewEvent }) {
  const calendar = useCalendar();
  const event = () => props.viewEvent.event;
  const editable = () => props.viewEvent.calendar.canEditEvents;
  const reminders = () => effectiveReminders(event(), props.viewEvent.calendar);
  return (
    <IconRow icon="bell">
      <For
        each={reminders()}
        fallback={<span class="oogle-details-muted">No reminders</span>}
      >
        {(reminder) => (
          <div class="oogle-reminder">
            <span>
              {reminderLabel(reminder.minutes) +
                (reminder.method === "email" ? " by email" : "")}
            </span>
            <Show when={event().reminders.useDefault}>
              <span class="oogle-details-muted"> · default</span>
            </Show>
            <Show when={editable()}>
              <IconButton
                icon="x"
                label="Remove reminder"
                class="oogle-reminder-remove"
                onClick={() =>
                  calendar.actions.updateEvent(props.viewEvent, {
                    reminders: withoutReminder(
                      event(),
                      props.viewEvent.calendar,
                      reminder,
                    ),
                  })
                }
              />
            </Show>
          </div>
        )}
      </For>
      <Show when={editable() && reminders().length < MAX_REMINDERS}>
        <select
          class={["dropdown", "oogle-reminder-add"]}
          aria-label="Add reminder"
          onChange={(changeEvent) => {
            const added = withAddedReminder(
              event(),
              props.viewEvent.calendar,
              Number(changeEvent.currentTarget.value),
            );
            if (added) {
              calendar.actions.updateEvent(props.viewEvent, {
                reminders: added,
              });
            }
            changeEvent.currentTarget.value = "";
          }}
        >
          <option value="">Add reminder</option>
          <For each={REMINDER_CHOICES}>
            {(minutes) => (
              <option value={String(minutes)}>{reminderLabel(minutes)}</option>
            )}
          </For>
        </select>
      </Show>
    </IconRow>
  );
}
