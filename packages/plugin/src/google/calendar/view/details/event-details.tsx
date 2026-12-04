import { Notice, sanitizeHTMLToDom } from "obsidian";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import type { GoogleCalendarEventPatch } from "../../google-calendar-client.ts";
import { useCalendar } from "../calendar-context.ts";
import { dayKey } from "../calendar-dates.ts";
import {
  changeEnd,
  dateFromInputValue,
  lastDayOfAllDayEvent,
  localDateTimeInputValue,
  moveStart,
  setAllDay,
} from "../calendar-event-edits.ts";
import { DRAFT_EVENT_KEY, type ViewEvent } from "../calendar-events.ts";
import { descriptionHasHtml, htmlToPlainText } from "../event-description.ts";
import { canEditGuests } from "../event-guests.ts";
import { eventTitle } from "../event-labels.ts";
import { withGoogleAccount } from "../google-links.ts";
import {
  DetailsHeader,
  DraftKindSwitch,
  IconRow,
  Section,
} from "./details-parts.tsx";
import { GuestsSection } from "./event-guests-section.tsx";
import { RemindersSection } from "./event-reminders-section.tsx";
import { RepeatRow } from "./event-repeat-row.tsx";

/**
 * An event, like Notion Calendar's panel: title, time, calendar, guests,
 * reminders, location and description. Editable when the calendar allows
 * it; edits save in Google when a field is left. For the draft, it is the
 * new event form: a calendar picker, and **Create** instead of saving per
 * field.
 */
export function EventDetails(props: { viewEvent: ViewEvent }) {
  const calendar = useCalendar();
  const event = () => props.viewEvent.event;
  const isDraft = () => props.viewEvent.key === DRAFT_EVENT_KEY;
  const readOnly = () => !isDraft() && !props.viewEvent.calendar.canEditEvents;
  const save = (patch: GoogleCalendarEventPatch | undefined) => {
    if (patch) calendar.actions.updateEvent(props.viewEvent, patch);
  };

  let titleEl: HTMLInputElement | undefined;
  let locationEl: HTMLInputElement | undefined;
  let descriptionEl: HTMLTextAreaElement | undefined;
  onSettled(() => {
    if (isDraft()) titleEl?.focus();
  });
  const create = () =>
    calendar.actions.createDraft({
      summary: titleEl?.value ?? event().summary,
      location: locationEl?.value ?? event().location,
      description: descriptionEl?.value ?? event().description,
    });

  return (
    <>
      <DetailsHeader
        heading={isDraft() ? "New event" : "Event"}
        badge={readOnly() ? "Read only" : undefined}
        onClose={() =>
          isDraft()
            ? calendar.actions.cancelDraft()
            : calendar.actions.selectEvent(undefined)
        }
      />
      <Show when={isDraft()}>
        <DraftKindSwitch />
      </Show>
      <div
        class="oogle-details-body"
        style={{ "--oogle-source-color": props.viewEvent.color }}
      >
        <input
          class="oogle-details-title"
          type="text"
          placeholder="(No title)"
          aria-label="(No title)"
          value={event().summary}
          readonly={readOnly()}
          ref={(element) => {
            titleEl = element;
          }}
          onChange={(changeEvent) =>
            save({ summary: changeEvent.currentTarget.value })
          }
          onKeyDown={(keyEvent) => {
            if (keyEvent.key === "Enter" && isDraft()) create();
          }}
        />

        <Section>
          <TimeRows viewEvent={props.viewEvent} readOnly={readOnly()} />
          <RepeatRow viewEvent={props.viewEvent} readOnly={readOnly()} />
        </Section>

        <Section>
          <IconRow icon="calendar">
            <Show
              when={isDraft()}
              fallback={
                <span class="oogle-details-list">
                  {props.viewEvent.calendar.summary}
                </span>
              }
            >
              <CalendarPicker viewEvent={props.viewEvent} />
            </Show>
          </IconRow>
          <IconRow icon="user">
            <span class="oogle-details-muted">
              {props.viewEvent.accountEmail}
            </span>
          </IconRow>
          <Show when={event().hangoutLink}>
            {(hangoutLink) => (
              <IconRow icon="video">
                <a
                  class="oogle-details-google-link"
                  href={withGoogleAccount(
                    hangoutLink(),
                    props.viewEvent.accountEmail,
                  )}
                >
                  Join Google Meet
                </a>
              </IconRow>
            )}
          </Show>
        </Section>

        <Show when={!isDraft()}>
          <Show
            when={
              event().attendees.length > 0 ||
              canEditGuests(event(), props.viewEvent.calendar)
            }
          >
            <Section>
              <GuestsSection viewEvent={props.viewEvent} />
            </Section>
          </Show>
          <Section>
            <RemindersSection viewEvent={props.viewEvent} />
          </Section>
        </Show>

        <Section>
          <IconRow icon="map-pin">
            <input
              class="oogle-details-plain-input"
              type="text"
              placeholder={readOnly() ? "No location" : "Add location"}
              aria-label="Location"
              value={event().location}
              readonly={readOnly()}
              ref={(element) => {
                locationEl = element;
              }}
              onChange={(changeEvent) =>
                save({ location: changeEvent.currentTarget.value })
              }
            />
          </IconRow>
        </Section>

        <Section>
          <Description
            description={event().description}
            readOnly={readOnly()}
            onTextArea={(element) => {
              descriptionEl = element;
            }}
            save={(description) => save({ description })}
          />
        </Section>

        <Show
          when={isDraft()}
          fallback={
            <Section>
              <div class="oogle-details-actions">
                <Show when={event().htmlLink}>
                  {(htmlLink) => (
                    <a
                      class="oogle-details-google-link"
                      href={withGoogleAccount(
                        htmlLink(),
                        props.viewEvent.accountEmail,
                      )}
                      aria-label={`Open ${eventTitle(props.viewEvent)} in Google Calendar`}
                    >
                      Open in Google Calendar
                    </a>
                  )}
                </Show>
                <Show when={!readOnly()}>
                  <button
                    type="button"
                    class={["mod-warning", "oogle-details-delete"]}
                    onClick={() =>
                      calendar.actions.deleteEvent(props.viewEvent)
                    }
                  >
                    Delete event
                  </button>
                </Show>
              </div>
            </Section>
          }
        >
          <Section>
            <div class="oogle-details-actions">
              <button type="button" class="mod-cta" onClick={create}>
                Create
              </button>
              <button
                type="button"
                onClick={() => calendar.actions.cancelDraft()}
              >
                Cancel
              </button>
            </div>
          </Section>
        </Show>
      </div>
    </>
  );
}

/**
 * Start and end, as dates for all-day events and as date and time for timed
 * ones, plus the all-day switch. Moving the start keeps the duration.
 */
function TimeRows(props: { viewEvent: ViewEvent; readOnly: boolean }) {
  const calendar = useCalendar();
  const event = () => props.viewEvent.event;
  const allDay = () => event().start.kind === "all-day";
  const save = (patch: GoogleCalendarEventPatch | undefined) => {
    if (patch) calendar.actions.updateEvent(props.viewEvent, patch);
  };
  const startValue = () => {
    const { start } = event();
    return start.kind === "all-day"
      ? start.day
      : localDateTimeInputValue(start.instant);
  };
  const endValue = () => {
    const { end } = event();
    if (end.kind === "timed") return localDateTimeInputValue(end.instant);
    const lastDay = lastDayOfAllDayEvent(end.day);
    return lastDay ? dayKey(lastDay) : end.day;
  };
  return (
    <>
      <IconRow icon="clock">
        <div class="oogle-details-time-range">
          <input
            class="oogle-details-due"
            type={allDay() ? "date" : "datetime-local"}
            aria-label="Start"
            value={startValue()}
            readonly={props.readOnly}
            onChange={(changeEvent) => {
              const start = dateFromInputValue(changeEvent.currentTarget.value);
              if (start) save(moveStart(event(), start));
            }}
          />
          <span class="oogle-details-muted">→</span>
          <input
            class="oogle-details-due"
            type={allDay() ? "date" : "datetime-local"}
            aria-label="End"
            value={endValue()}
            readonly={props.readOnly}
            onChange={(changeEvent) => {
              const input = changeEvent.currentTarget;
              const end = dateFromInputValue(input.value);
              if (!end) return;
              const patch = changeEnd(event(), end);
              if (patch) {
                save(patch);
              } else {
                new Notice("The end has to be after the start.");
                input.value = endValue();
              }
            }}
          />
        </div>
      </IconRow>
      <IconRow icon="sun">
        <label class="oogle-details-completed">
          <input
            type="checkbox"
            checked={allDay()}
            disabled={props.readOnly}
            onChange={(changeEvent) =>
              save(setAllDay(event(), changeEvent.currentTarget.checked))
            }
          />
          All day
        </label>
      </IconRow>
    </>
  );
}

/** Calendars the user can write to, labeled with their account when needed. */
function CalendarPicker(props: { viewEvent: ViewEvent }) {
  const calendar = useCalendar();
  const severalAccounts = () =>
    new Set(calendar.writableCalendars.map(({ accountEmail }) => accountEmail))
      .size > 1;
  const isCurrent = (accountEmail: string, calendarId: string) =>
    calendarId === props.viewEvent.calendar.id &&
    accountEmail === props.viewEvent.accountEmail;
  return (
    <select
      class={["dropdown", "oogle-details-calendar-select"]}
      aria-label="Calendar"
      onChange={(changeEvent) =>
        calendar.actions.setDraftCalendar(changeEvent.currentTarget.value)
      }
    >
      <For each={calendar.writableCalendars}>
        {(writable) => (
          <option
            value={writable.key}
            selected={isCurrent(writable.accountEmail, writable.calendar.id)}
          >
            {severalAccounts()
              ? `${writable.calendar.summary} (${writable.accountEmail})`
              : writable.calendar.summary}
          </option>
        )}
      </For>
    </select>
  );
}

/**
 * Plain descriptions are a text area. HTML ones from Google show formatted;
 * **Edit as text** turns them into a text area of their plain text.
 */
function Description(props: {
  description: string;
  readOnly: boolean;
  onTextArea: (element: HTMLTextAreaElement) => void;
  save: (description: string) => void;
}) {
  const [editingAsText, setEditingAsText] = createSignal(false);
  const formatted = () =>
    descriptionHasHtml(props.description) && !editingAsText();
  return (
    <Show
      when={formatted()}
      fallback={
        <textarea
          class="oogle-details-description"
          placeholder={props.readOnly ? "No description" : "Add description"}
          aria-label="Description"
          value={
            descriptionHasHtml(props.description)
              ? htmlToPlainText(props.description)
              : props.description
          }
          readonly={props.readOnly}
          ref={(element) => props.onTextArea(element)}
          onChange={(changeEvent) =>
            props.save(changeEvent.currentTarget.value)
          }
        />
      }
    >
      <FormattedHtml html={props.description} />
      <Show when={!props.readOnly}>
        <button
          type="button"
          class="oogle-details-edit-description"
          onClick={() => setEditingAsText(true)}
        >
          Edit as text
        </button>
      </Show>
    </Show>
  );
}

/** HTML from Google, cleaned by Obsidian's sanitizer; follows changes. */
function FormattedHtml(props: { html: string }) {
  let containerEl: HTMLDivElement | undefined;
  createEffect(
    () => props.html,
    (html) => containerEl?.replaceChildren(sanitizeHTMLToDom(html)),
  );
  return (
    <div
      class="oogle-details-formatted-description"
      ref={(element) => {
        containerEl = element;
      }}
    />
  );
}
