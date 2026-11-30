import {
  moveTimedTo,
  newEventTimes,
  resizeTimedTo,
  snapMinute,
} from "../calendar-event-edits.ts";
import { DRAFT_EVENT_KEY, type ViewEvent } from "../calendar-events.ts";
import type { CalendarViewContext } from "../calendar-view-context.ts";

/** Moves shorter than this are clicks. */
const DRAG_THRESHOLD_PX = 4;

type Gesture =
  | {
      kind: "move";
      viewEvent: ViewEvent;
      sourceEl: HTMLElement;
      /** Minutes between the event's start and where it was grabbed. */
      grabOffset: number;
    }
  | {
      kind: "resize";
      viewEvent: ViewEvent;
      sourceEl: HTMLElement;
      dayIndex: number;
    }
  | { kind: "create"; dayIndex: number; anchorMinute: number };

/**
 * Pointer gestures in the time grid, like Notion Calendar:
 * - drag an event to move it, across days too;
 * - drag its bottom edge to change the end;
 * - click an empty slot for a one hour event, or drag for a longer one.
 *
 * While dragging, a preview of its own sits in the grid and the original
 * fades; the rendered events are never moved, so the view stays in charge
 * of them. Dropping saves the change.
 */
export function enableTimeGridPointer({
  bodyEl,
  days,
  context,
}: {
  bodyEl: HTMLElement;
  /** The grid's days, in column order. */
  days: () => readonly Date[];
  context: CalendarViewContext;
}): void {
  let gesture: Gesture | undefined;
  let startPoint: { x: number; y: number } | undefined;
  let dragging = false;
  let previewEl: HTMLElement | undefined;
  let lastPosition: { dayIndex: number; minute: number } | undefined;

  const columnEls = () => [
    ...bodyEl.querySelectorAll<HTMLElement>(".oogle-day-column"),
  ];
  const positionAt = (clientX: number, clientY: number) => {
    const columns = columnEls();
    const dayIndex = Math.max(
      0,
      columns.findIndex((columnEl) => {
        const rect = columnEl.getBoundingClientRect();
        return clientX >= rect.left && clientX < rect.right;
      }),
    );
    const rect = (columns[dayIndex] ?? bodyEl).getBoundingClientRect();
    const minute = ((clientY - rect.top) / rect.height) * 24 * 60;
    return { dayIndex, minute };
  };

  const endGesture = () => {
    previewEl?.remove();
    previewEl = undefined;
    if (gesture && gesture.kind !== "create") {
      gesture.sourceEl.removeClass("is-drag-source");
    }
    gesture = undefined;
    startPoint = undefined;
    lastPosition = undefined;
  };

  bodyEl.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const target = event.target as Node | null;
    if (!target?.instanceOf(Element)) return;
    const blockEl = target.closest<HTMLElement>(".oogle-event-block");
    const position = positionAt(event.clientX, event.clientY);
    if (blockEl) {
      const viewEvent = eventOfElement(blockEl, context);
      if (!viewEvent || !blockEl.hasClass("is-editable")) return;
      gesture = target.closest(".oogle-event-resize-handle")
        ? {
            kind: "resize",
            viewEvent,
            sourceEl: blockEl,
            dayIndex: columnEls().indexOf(blockEl.parentElement as HTMLElement),
          }
        : {
            kind: "move",
            viewEvent,
            sourceEl: blockEl,
            grabOffset:
              position.minute - Number(blockEl.dataset["startMinute"]),
          };
    } else if (target.closest(".oogle-hour-slot")) {
      gesture = {
        kind: "create",
        dayIndex: position.dayIndex,
        anchorMinute: Math.floor(position.minute / 30) * 30,
      };
    } else {
      return;
    }
    startPoint = { x: event.clientX, y: event.clientY };
    dragging = false;
  });

  bodyEl.addEventListener("pointermove", (event) => {
    if (!gesture || !startPoint) return;
    if (
      !dragging &&
      Math.hypot(event.clientX - startPoint.x, event.clientY - startPoint.y) <
        DRAG_THRESHOLD_PX
    ) {
      return;
    }
    if (!dragging) {
      // Only now: capturing earlier would send the click to the grid
      // instead of the event, and clicks select events.
      bodyEl.setPointerCapture(event.pointerId);
      dragging = true;
    }
    lastPosition = positionAt(event.clientX, event.clientY);
    previewEl = showPreview({
      gesture,
      position: lastPosition,
      columnEls: columnEls(),
      previewEl,
    });
  });

  bodyEl.addEventListener("pointerup", (event) => {
    const finished = gesture;
    const finishedPosition =
      lastPosition ?? positionAt(event.clientX, event.clientY);
    const wasDragging = dragging;
    endGesture();
    if (!finished) return;
    if (bodyEl.hasPointerCapture(event.pointerId)) {
      bodyEl.releasePointerCapture(event.pointerId);
    }
    if (!wasDragging) {
      // A click: events select themselves; an empty slot starts a new event.
      if (finished.kind === "create") {
        const day = days()[finished.dayIndex];
        if (day) {
          context.actions.startDraft(
            newEventTimes({
              day,
              allDay: false,
              startMinute: finished.anchorMinute,
            }),
          );
        }
      }
      return;
    }
    swallowNextClick(bodyEl);
    commitGesture(finished, finishedPosition, days(), context);
  });

  bodyEl.addEventListener("pointercancel", endGesture);
}

/** Places the preview for the gesture; returns it for the next move. */
function showPreview({
  gesture,
  position: { dayIndex, minute },
  columnEls,
  previewEl,
}: {
  gesture: Gesture;
  position: { dayIndex: number; minute: number };
  columnEls: readonly HTMLElement[];
  previewEl: HTMLElement | undefined;
}): HTMLElement | undefined {
  const preview =
    previewEl ??
    (gesture.kind === "create"
      ? createDiv({ cls: ["oogle-event", "oogle-event-block", "is-draft"] })
      : (gesture.sourceEl.cloneNode(true) as HTMLElement));
  preview.addClass("is-drag-preview");
  if (gesture.kind === "move") {
    gesture.sourceEl.addClass("is-drag-source");
    const startMinute = snapMinute(minute - gesture.grabOffset);
    preview.setCssProps({
      "--oogle-event-start": String(startMinute / 1440),
      "--oogle-event-column": "0",
      "--oogle-event-columns": "1",
    });
    columnEls[dayIndex]?.appendChild(preview);
  } else if (gesture.kind === "resize") {
    gesture.sourceEl.addClass("is-drag-source");
    const startMinute = Number(gesture.sourceEl.dataset["startMinute"]);
    const endMinute = Math.max(startMinute + 15, snapMinute(minute));
    preview.setCssProps({
      "--oogle-event-length": String((endMinute - startMinute) / 1440),
    });
    columnEls[gesture.dayIndex]?.appendChild(preview);
  } else {
    const { startMinute, endMinute } = createRange(gesture, minute);
    preview.setCssProps({
      "--oogle-event-start": String(startMinute / 1440),
      "--oogle-event-length": String((endMinute - startMinute) / 1440),
      "--oogle-event-column": "0",
      "--oogle-event-columns": "1",
    });
    columnEls[gesture.dayIndex]?.appendChild(preview);
  }
  return preview;
}

function commitGesture(
  gesture: Gesture,
  { dayIndex, minute }: { dayIndex: number; minute: number },
  days: readonly Date[],
  context: CalendarViewContext,
): void {
  if (gesture.kind === "create") {
    const createDay = days[gesture.dayIndex];
    if (!createDay) return;
    context.actions.startDraft(
      newEventTimes({
        day: createDay,
        allDay: false,
        ...createRange(gesture, minute),
      }),
    );
    return;
  }
  const day = days[gesture.kind === "resize" ? gesture.dayIndex : dayIndex];
  if (!day) return;
  const patch =
    gesture.kind === "move"
      ? moveTimedTo(gesture.viewEvent.event, {
          day,
          startMinute: snapMinute(minute - gesture.grabOffset),
        })
      : resizeTimedTo(gesture.viewEvent.event, {
          day,
          endMinute: snapMinute(minute),
        });
  if (patch) context.actions.updateEvent(gesture.viewEvent, patch);
}

/** Dragging up from the anchor makes the anchor the end. */
function createRange(
  gesture: Extract<Gesture, { kind: "create" }>,
  minute: number,
): { startMinute: number; endMinute: number } {
  const current = snapMinute(minute);
  return current >= gesture.anchorMinute
    ? {
        startMinute: gesture.anchorMinute,
        endMinute: Math.max(gesture.anchorMinute + 15, current),
      }
    : { startMinute: current, endMinute: gesture.anchorMinute + 30 };
}

export function eventOfElement(
  element: HTMLElement,
  context: CalendarViewContext,
): ViewEvent | undefined {
  const key = element.dataset["eventKey"];
  if (key === DRAFT_EVENT_KEY) return context.draftEvent;
  return context.visibleEvents.find((viewEvent) => viewEvent.key === key);
}

/** A drag ends with a click; that click shouldn't also select. */
export function swallowNextClick(containerEl: HTMLElement): void {
  const swallow = (event: MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
  };
  containerEl.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(
    () => containerEl.removeEventListener("click", swallow, { capture: true }),
    0,
  );
}
