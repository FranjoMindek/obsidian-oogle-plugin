import type { GoogleCalendarEventPatch } from "../../google-calendar-client.ts";
import { eventRefOf } from "../calendar-event-changes.ts";
import { withPatch } from "../calendar-event-edits.ts";
import { DRAFT_EVENT_KEY, type ViewEvent } from "../calendar-events.ts";
import type { CalendarViewActions } from "../calendar-view-context.ts";
import { openCustomRepeatModal } from "../details/custom-repeat-modal.tsx";
import { eventRepeatOf, recurrenceWithRule } from "../event-recurrence.ts";
import type { CalendarModelDeps, CalendarState } from "./calendar-state.ts";

/** Editing events: fields, times, and repeat rules. */
export function createEventActions(
  state: CalendarState,
  { app }: CalendarModelDeps,
) {
  /** Saves an edit, or for the draft, only changes the draft. */
  const updateEvent = (
    viewEvent: ViewEvent,
    patch: GoogleCalendarEventPatch,
  ) => {
    const current = state.draft();
    if (viewEvent.key === DRAFT_EVENT_KEY && current) {
      state.setDraft({ ...current, event: withPatch(current.event, patch) });
    } else {
      void state.eventChanges.editEvent(eventRefOf(viewEvent), patch);
    }
  };

  /** **Custom…** in the repeat picker, starting from the current rule. */
  const chooseCustomRepeat = async (
    viewEvent: ViewEvent,
    recurrence: readonly string[],
  ) => {
    const repeat = eventRepeatOf(recurrence);
    const { start } = viewEvent.event;
    const rule = await openCustomRepeatModal(app, {
      initial: repeat.kind === "rule" ? repeat.rule : undefined,
      start,
    });
    if (rule) {
      updateEvent(viewEvent, {
        recurrence: recurrenceWithRule({ recurrence, rule, start }),
      });
    }
  };

  return {
    updateEvent,
    chooseCustomRepeat: (viewEvent, recurrence) =>
      void chooseCustomRepeat(viewEvent, recurrence),
  } satisfies Partial<CalendarViewActions>;
}
