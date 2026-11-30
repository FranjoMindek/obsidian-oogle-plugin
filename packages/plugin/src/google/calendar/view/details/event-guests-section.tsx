import { Notice } from "obsidian";
import { For, Show } from "solid-js";
import type {
  GoogleAttendeeResponse,
  GoogleEventAttendee,
} from "../../google-calendar-client.ts";
import { useCalendar } from "../calendar-context.ts";
import type { ViewEvent } from "../calendar-events.ts";
import {
  canEditGuests,
  ownResponse,
  sortedGuests,
  withAddedGuest,
  withOwnResponse,
  withoutGuest,
} from "../event-guests.ts";
import { Icon, IconButton, ariaBoolean } from "../ui.tsx";
import { IconRow } from "./details-parts.tsx";

/**
 * Guests with their replies, the user's own reply, and for organizers
 * adding and removing guests. Google emails guests about guest changes.
 */
export function GuestsSection(props: { viewEvent: ViewEvent }) {
  const calendar = useCalendar();
  const event = () => props.viewEvent.event;
  const editable = () => canEditGuests(event(), props.viewEvent.calendar);
  const response = () => ownResponse(event().attendees);
  const saveGuests = (attendees: GoogleEventAttendee[]) =>
    calendar.actions.updateEvent(props.viewEvent, { attendees });

  return (
    <>
      <IconRow icon="users">
        <span class="oogle-details-muted">
          {guestSummary(event().attendees)}
        </span>
      </IconRow>
      <Show
        when={
          response() &&
          !event().organizedBySelf &&
          props.viewEvent.calendar.canEditEvents
        }
      >
        <div class="oogle-own-response">
          <span class="oogle-details-muted">Going?</span>
          <For each={RESPONSE_CHOICES}>
            {([choice, label]) => (
              <button
                type="button"
                class={{ "mod-cta": response() === choice }}
                aria-pressed={ariaBoolean(response() === choice)}
                onClick={() =>
                  saveGuests(withOwnResponse(event().attendees, choice))
                }
              >
                {label}
              </button>
            )}
          </For>
        </div>
      </Show>
      <div class="oogle-guest-list">
        <For each={sortedGuests(event().attendees)}>
          {(guest) => (
            <div class="oogle-guest">
              <Icon
                class={["oogle-guest-status", `is-${guest.responseStatus}`]}
                name={RESPONSE_ICONS[guest.responseStatus]}
              />
              <div class="oogle-guest-name">
                <span>{guest.displayName ?? guest.email}</span>
                <Show when={guestNotes(guest)}>
                  <span class="oogle-details-muted">
                    {` · ${guestNotes(guest)}`}
                  </span>
                </Show>
              </div>
              <Show when={editable() && !guest.organizer}>
                <IconButton
                  icon="x"
                  label={`Remove ${guest.email}`}
                  class="oogle-guest-remove"
                  onClick={() =>
                    saveGuests(withoutGuest(event().attendees, guest.email))
                  }
                />
              </Show>
            </div>
          )}
        </For>
      </div>
      <Show when={editable()}>
        <input
          class="oogle-details-plain-input"
          type="email"
          placeholder="Add guest email"
          aria-label="Add guest"
          onKeyDown={(keyEvent) => {
            if (keyEvent.key !== "Enter") return;
            const attendees = withAddedGuest(
              event().attendees,
              keyEvent.currentTarget.value,
            );
            if (attendees) {
              saveGuests(attendees);
              keyEvent.currentTarget.value = "";
            } else {
              new Notice("Enter the email of someone not invited yet.");
            }
          }}
        />
      </Show>
    </>
  );
}

function guestNotes(guest: GoogleEventAttendee): string {
  return [
    ...(guest.organizer ? ["Organizer"] : []),
    ...(guest.optional ? ["Optional"] : []),
    ...(guest.self ? ["You"] : []),
  ].join(", ");
}

/** `3 guests · 2 yes, 1 awaiting`. */
function guestSummary(guests: readonly GoogleEventAttendee[]): string {
  if (guests.length === 0) return "No guests";
  const counts = new Map<GoogleAttendeeResponse, number>();
  for (const { responseStatus } of guests) {
    counts.set(responseStatus, (counts.get(responseStatus) ?? 0) + 1);
  }
  const parts = (
    ["accepted", "tentative", "declined", "needsAction"] as const
  ).flatMap((status) => {
    const count = counts.get(status);
    return count ? [`${count} ${RESPONSE_COUNT_NAMES[status]}`] : [];
  });
  return `${guests.length} guest${guests.length === 1 ? "" : "s"} · ${parts.join(", ")}`;
}

const RESPONSE_CHOICES: [GoogleAttendeeResponse, string][] = [
  ["accepted", "Yes"],
  ["declined", "No"],
  ["tentative", "Maybe"],
];

const RESPONSE_ICONS: Record<GoogleAttendeeResponse, string> = {
  accepted: "circle-check",
  declined: "circle-x",
  tentative: "circle-help",
  needsAction: "circle",
};

const RESPONSE_COUNT_NAMES: Record<GoogleAttendeeResponse, string> = {
  accepted: "yes",
  declined: "no",
  tentative: "maybe",
  needsAction: "awaiting",
};
