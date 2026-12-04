import { type App, ConfirmationModal } from "obsidian";
import type { RecurringScope } from "./recurring-event-changes.ts";

/**
 * Asks which occurrences of a repeating event an edit changes, like Google
 * Calendar. `undefined` when cancelled.
 */
export function askRecurringScope(
  app: App,
  { scopes }: { scopes: readonly RecurringScope[] },
): Promise<RecurringScope | undefined> {
  return new Promise((resolve) => {
    let scope = scopes[0];
    let chosen: RecurringScope | undefined;
    const content = createFragment((fragment) =>
      appendScopeChoices(fragment, {
        scopes,
        onChange: (next) => {
          scope = next;
        },
      }),
    );
    const modal = new ConfirmationModal(app)
      .setTitle("Edit repeating event")
      .setContent(content)
      .addButton((button) =>
        button
          .setButtonText("Save")
          .setCta()
          .setInitialFocus()
          .onClick(() => {
            chosen = scope;
          }),
      )
      .addCancelButton();
    const close = modal.onClose.bind(modal);
    modal.onClose = () => {
      close();
      resolve(chosen);
    };
    modal.open();
  });
}

/** Radio buttons for the scopes, the first checked. */
export function appendScopeChoices(
  parentEl: DocumentFragment | HTMLElement,
  {
    scopes,
    onChange,
  }: {
    scopes: readonly RecurringScope[];
    onChange: (scope: RecurringScope) => void;
  },
): void {
  const groupEl = parentEl.createDiv({
    cls: "oogle-scope-choices",
    attr: { role: "radiogroup", "aria-label": "Apply to" },
  });
  const name = `oogle-scope-${Math.random().toString(36).slice(2)}`;
  scopes.forEach((scope, index) => {
    const labelEl = groupEl.createEl("label", {
      cls: "oogle-confirm-checkbox",
    });
    const radioEl = labelEl.createEl("input", {
      attr: { type: "radio", name, value: scope },
    });
    radioEl.checked = index === 0;
    radioEl.addEventListener("change", () => {
      if (radioEl.checked) onChange(scope);
    });
    labelEl.appendText(SCOPE_LABELS[scope]);
  });
}

const SCOPE_LABELS: Record<RecurringScope, string> = {
  this: "This event",
  following: "This and following events",
  all: "All events",
};
