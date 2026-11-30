import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { useCalendar } from "../calendar-context.ts";
import type { DraftKind } from "../calendar-view-context.ts";
import { Icon, IconButton, ariaBoolean } from "../ui.tsx";

/** The panel heading, an optional badge, and a close button. */
export function DetailsHeader(props: {
  heading: string;
  badge?: string | undefined;
  onClose?: (() => void) | undefined;
}) {
  return (
    <div class="oogle-details-header">
      <span class="oogle-details-heading">{props.heading}</span>
      <Show when={props.badge}>
        <span class="oogle-details-badge">{props.badge}</span>
      </Show>
      <Show when={props.onClose}>
        {(close) => (
          <IconButton icon="x" label="Close" onClick={() => close()()} />
        )}
      </Show>
    </div>
  );
}

/** A group of rows, divided from the next like Notion Calendar's panel. */
export function Section(props: { children: JSX.Element }) {
  return <div class="oogle-details-section">{props.children}</div>;
}

/** A row with an icon on the left. */
export function IconRow(props: { icon: string; children: JSX.Element }) {
  return (
    <div class="oogle-details-row">
      <Icon class="oogle-details-icon" name={props.icon} />
      <div class="oogle-details-row-content">{props.children}</div>
    </div>
  );
}

/**
 * **Event | Task** for a draft that can be either. Each shows its own
 * fields, so the choice comes first.
 */
export function DraftKindSwitch() {
  const calendar = useCalendar();
  const current = (): DraftKind => (calendar.draftTask ? "task" : "event");
  return (
    <Show when={calendar.draftKinds.length > 1}>
      <div class="oogle-draft-kind-switch" role="group" aria-label="Create">
        <For each={calendar.draftKinds}>
          {(kind) => (
            <button
              type="button"
              class={["oogle-draft-kind", { "is-active": kind === current() }]}
              aria-pressed={ariaBoolean(kind === current())}
              onClick={() => calendar.actions.setDraftKind(kind)}
            >
              {DRAFT_KIND_NAMES[kind]}
            </button>
          )}
        </For>
      </div>
    </Show>
  );
}

const DRAFT_KIND_NAMES: Record<DraftKind, string> = {
  event: "Event",
  task: "Task",
};
