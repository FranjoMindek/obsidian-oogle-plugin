import { shiftByDays } from "../calendar-event-edits.ts";
import { dateFromDayKey } from "../calendar-dates.ts";
import type { CalendarViewContext } from "../calendar-view-context.ts";
import { eventOfElement, swallowNextClick } from "./time-grid-pointer.ts";

/** Moves shorter than this are clicks. */
const DRAG_THRESHOLD_PX = 4;

/**
 * Drags events between day cells, keeping their times: all-day bars in the
 * week's All-day row, and any event in the month grid. Cells carry their day
 * in `data-day-key`. It only adds and removes classes for feedback; the view
 * re-renders the event where it lands.
 */
export function enableDayDrag({
  containerEl,
  context,
}: {
  containerEl: HTMLElement;
  context: CalendarViewContext;
}): void {
  let drag:
    | {
        eventEl: HTMLElement;
        fromDayKey: string;
        startX: number;
        startY: number;
        dragging: boolean;
        targetCellEl: HTMLElement | undefined;
      }
    | undefined;

  const cellAt = (clientX: number, clientY: number) =>
    activeDocument
      .elementsFromPoint(clientX, clientY)
      .find(
        (element): element is HTMLElement =>
          element.instanceOf(HTMLElement) &&
          element.dataset["dayKey"] !== undefined &&
          containerEl.contains(element),
      );

  containerEl.addEventListener("pointerdown", (event) => {
    const target = event.target as Node | null;
    if (event.button !== 0 || !target?.instanceOf(Element)) return;
    const eventEl = target.closest<HTMLElement>(
      ".oogle-event-all-day.is-editable, .oogle-event-row.is-editable",
    );
    const fromDayKey =
      eventEl?.closest<HTMLElement>("[data-day-key]")?.dataset["dayKey"];
    if (!eventEl || !fromDayKey) return;
    drag = {
      eventEl,
      fromDayKey,
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      targetCellEl: undefined,
    };
  });

  containerEl.addEventListener("pointermove", (event) => {
    if (!drag) return;
    if (
      !drag.dragging &&
      Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <
        DRAG_THRESHOLD_PX
    ) {
      return;
    }
    if (!drag.dragging) {
      // Only now, so a plain click still reaches the event.
      containerEl.setPointerCapture(event.pointerId);
      drag.dragging = true;
    }
    drag.eventEl.addClass("is-dragging");
    const cellEl = cellAt(event.clientX, event.clientY);
    if (cellEl !== drag.targetCellEl) {
      drag.targetCellEl?.removeClass("is-drop-target");
      cellEl?.addClass("is-drop-target");
      drag.targetCellEl = cellEl;
    }
  });

  containerEl.addEventListener("pointerup", (event) => {
    const finished = drag;
    drag = undefined;
    finished?.targetCellEl?.removeClass("is-drop-target");
    finished?.eventEl.removeClass("is-dragging");
    if (!finished?.dragging) return;
    if (containerEl.hasPointerCapture(event.pointerId)) {
      containerEl.releasePointerCapture(event.pointerId);
    }
    swallowNextClick(containerEl);
    const viewEvent = eventOfElement(finished.eventEl, context);
    const from = dateFromDayKey(finished.fromDayKey);
    const to = dateFromDayKey(finished.targetCellEl?.dataset["dayKey"] ?? "");
    const patch =
      viewEvent && from && to
        ? shiftByDays(
            viewEvent.event,
            Math.round((to.getTime() - from.getTime()) / 86_400_000),
          )
        : undefined;
    if (viewEvent && patch) context.actions.updateEvent(viewEvent, patch);
  });

  containerEl.addEventListener("pointercancel", () => {
    drag?.targetCellEl?.removeClass("is-drop-target");
    drag?.eventEl.removeClass("is-dragging");
    drag = undefined;
  });
}
