import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { useCalendar } from "./calendar-context.ts";
import {
  DRAFT_EVENT_KEY,
  type PlacedTimedEvent,
  type ViewEvent,
} from "./calendar-events.ts";
import { calendarFormat } from "./calendar-format.ts";
import { eventTitle, isEditable, timeRange } from "./event-labels.ts";
import { isAddToSelectionClick } from "./ui.tsx";

/** Blocks shorter than this show the title and time on one line. */
const ONE_LINE_MINUTES = 45;

/** A timed event in a day column, placed by `layoutTimedEvents`. */
export function TimedEventBlock(props: { placed: PlacedTimedEvent }) {
  const calendar = useCalendar();
  return (
    <EventElement
      viewEvent={props.placed.viewEvent}
      class={[
        "oogle-event-block",
        {
          "is-short":
            props.placed.endMinute - props.placed.startMinute <
            ONE_LINE_MINUTES,
          "is-ongoing": isOngoing(props.placed.viewEvent, calendar.now),
        },
      ]}
      style={{
        "--oogle-event-start": String(props.placed.startMinute / 1440),
        "--oogle-event-length": String(
          (props.placed.endMinute - props.placed.startMinute) / 1440,
        ),
        "--oogle-event-column": String(props.placed.column),
        "--oogle-event-columns": String(props.placed.columnCount),
      }}
      startMinute={props.placed.startMinute}
    >
      <span class="oogle-event-title">
        {eventTitle(props.placed.viewEvent)}
      </span>
      <span class="oogle-event-time">{timeRange(props.placed.viewEvent)}</span>
      <Show when={isEditable(props.placed.viewEvent)}>
        <div class="oogle-event-resize-handle" aria-hidden="true" />
      </Show>
    </EventElement>
  );
}

/** Whether `now` is between the event's start and end. */
function isOngoing({ event: { start, end } }: ViewEvent, now: Date): boolean {
  return (
    start.kind === "timed" &&
    end.kind === "timed" &&
    start.instant <= now &&
    now < end.instant
  );
}

/** An all-day event: a filled bar in the event's color. */
export function AllDayEventChip(props: { viewEvent: ViewEvent }) {
  return (
    <EventElement viewEvent={props.viewEvent} class="oogle-event-all-day">
      <span class="oogle-event-title">{eventTitle(props.viewEvent)}</span>
    </EventElement>
  );
}

/** A timed event as a line: a color dot, the start time and the title. */
export function EventRow(props: { viewEvent: ViewEvent }) {
  const startTime = () => {
    const { start } = props.viewEvent.event;
    return start.kind === "timed" ? calendarFormat.time(start.instant) : "";
  };
  return (
    <EventElement viewEvent={props.viewEvent} class="oogle-event-row">
      <span class="oogle-event-dot" />
      <Show when={startTime()}>
        <span class="oogle-event-time">{startTime()}</span>
      </Show>
      <span class="oogle-event-title">{eventTitle(props.viewEvent)}</span>
    </EventElement>
  );
}

/**
 * What every event element shares: its color, selection, and the data the
 * drag code reads (`data-event-key`, `data-start-minute`).
 */
function EventElement(props: {
  viewEvent: ViewEvent;
  class: JSX.ClassValue;
  style?: Record<string, string>;
  startMinute?: number;
  children: JSX.Element;
}) {
  const calendar = useCalendar();
  const isDraft = () => props.viewEvent.key === DRAFT_EVENT_KEY;
  const item = () => ({ kind: "event" as const, key: props.viewEvent.key });
  return (
    <div
      class={[
        "oogle-event",
        props.class,
        {
          "is-selected": calendar.isSelected(item()),
          "is-draft": isDraft(),
          "is-editable": isEditable(props.viewEvent),
        },
      ]}
      style={{ "--oogle-source-color": props.viewEvent.color, ...props.style }}
      role="button"
      tabindex="0"
      aria-label={eventTitle(props.viewEvent)}
      data-event-key={props.viewEvent.key}
      data-start-minute={props.startMinute}
      onClick={(event) => {
        event.stopPropagation();
        // The draft is already in the details panel.
        if (isDraft()) return;
        if (isAddToSelectionClick(event)) {
          calendar.actions.toggleSelected(item());
        } else {
          calendar.actions.selectEvent(props.viewEvent);
        }
      }}
      onContextMenu={(event) => {
        event.stopPropagation();
        if (!isDraft()) calendar.actions.openItemMenu(event, item());
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !isDraft()) {
          calendar.actions.selectEvent(props.viewEvent);
        }
      }}
    >
      {props.children}
    </div>
  );
}
