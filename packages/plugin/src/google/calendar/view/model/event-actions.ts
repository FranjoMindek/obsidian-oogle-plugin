import { reportFailure } from "../../../../obsidian/report-failure.ts";
import type { GoogleCalendarEventPatch } from "../../google-calendar-client.ts";
import { withPatch } from "../calendar-event-edits.ts";
import { DRAFT_EVENT_KEY, type ViewEvent } from "../calendar-events.ts";
import type { CalendarViewActions } from "../calendar-view-context.ts";
import { openCustomRepeatModal } from "../details/custom-repeat-modal.tsx";
import { eventRepeatOf, recurrenceWithRule } from "../event-recurrence.ts";
import {
  isOccurrence,
  type RecurringScope,
  withTimesForRecurrence,
} from "../recurring-event-changes.ts";
import { askRecurringScope } from "../recurring-scope.ts";
import type { CalendarModelDeps, CalendarState } from "./calendar-state.ts";

/** Editing events: fields, times, and repeat rules. */
export function createEventActions(
  state: CalendarState,
  { app }: CalendarModelDeps,
) {
  /**
   * Saves an edit. For an occurrence of a repeating event, first asks
   * whether it applies to it, the ones after it, or all of them; a new
   * rule only applies to the ones after it or all.
   */
  const saveEvent = async (
    viewEvent: ViewEvent,
    patch: GoogleCalendarEventPatch,
  ) => {
    const found = state.loadedEventOf(viewEvent);
    if (!found) return;
    const { account, loadedEvent } = found;
    // Puts back what was moved or typed.
    const showSavedEvents = () =>
      state.setLoadedEvents([...state.eventsStore.events]);
    let scope: RecurringScope = "this";
    if (isOccurrence(loadedEvent.event)) {
      const chosen = await askRecurringScope(app, {
        scopes: patch.recurrence
          ? ["following", "all"]
          : ["this", "following", "all"],
      });
      if (!chosen) {
        showSavedEvents();
        return;
      }
      scope = chosen;
    }
    try {
      if (scope === "this") {
        await state.eventsStore.patchEvent({
          loadedEvent,
          account,
          patch: withTimesForRecurrence(patch, loadedEvent.event),
        });
      } else {
        await state.eventsStore.patchSeries({
          loadedEvent,
          account,
          patch,
          scope,
        });
        state.setSeriesByEventKey(new Map());
      }
    } catch (error) {
      reportFailure(error, {
        action: "saving the event",
        notice: `Couldn't save ${viewEvent.event.summary || "the event"}.`,
      });
      showSavedEvents();
    }
  };

  /** Saves an edit, or for the draft, only changes the draft. */
  const updateEvent = (
    viewEvent: ViewEvent,
    patch: GoogleCalendarEventPatch,
  ) => {
    const current = state.draft();
    if (viewEvent.key === DRAFT_EVENT_KEY && current) {
      state.setDraft({ ...current, event: withPatch(current.event, patch) });
    } else {
      void saveEvent(viewEvent, patch);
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

  /** Fetches the series of an occurrence, for its repeat rule. */
  const loadSeries = async (viewEvent: ViewEvent) => {
    if (state.seriesByEventKey().has(viewEvent.key)) return;
    const found = state.loadedEventOf(viewEvent);
    if (!found) return;
    state.setSeriesByEventKey((byKey) =>
      new Map(byKey).set(viewEvent.key, null),
    );
    try {
      const series = await state.eventsStore.getSeries(found);
      state.setSeriesByEventKey((byKey) =>
        new Map(byKey).set(viewEvent.key, series ?? null),
      );
    } catch (error) {
      reportFailure(error, { action: "loading the event's series" });
    }
  };

  return {
    updateEvent,
    chooseCustomRepeat: (viewEvent, recurrence) =>
      void chooseCustomRepeat(viewEvent, recurrence),
    loadSeries: (viewEvent) => void loadSeries(viewEvent),
  } satisfies Partial<CalendarViewActions>;
}
