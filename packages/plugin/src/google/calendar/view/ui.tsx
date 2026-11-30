import type { JSX } from "@solidjs/web";
import { setIcon } from "obsidian";
import { createEffect } from "solid-js";

/** An Obsidian (Lucide) icon. */
export function Icon(props: { name: string; class?: JSX.ClassValue }) {
  let iconEl: HTMLSpanElement | undefined;
  createEffect(
    () => props.name,
    (name) => {
      if (!iconEl) return;
      iconEl.empty();
      setIcon(iconEl, name);
    },
  );
  return (
    <span
      class={["oogle-icon", props.class]}
      ref={(element) => {
        iconEl = element;
      }}
    />
  );
}

/** A borderless icon button in Obsidian's style. */
export function IconButton(props: {
  icon: string;
  label: string;
  onClick: () => void;
  class?: JSX.ClassValue;
}) {
  return (
    <button
      type="button"
      class={["clickable-icon", "oogle-icon-button", props.class]}
      aria-label={props.label}
      onClick={() => props.onClick()}
    >
      <Icon name={props.icon} />
    </button>
  );
}

/** ARIA states take the words `true` and `false`. */
export function ariaBoolean(value: boolean): "true" | "false" {
  return value ? "true" : "false";
}

/** Cmd/Ctrl/Shift-click adds to the selection instead of replacing it. */
export function isAddToSelectionClick(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey;
}
