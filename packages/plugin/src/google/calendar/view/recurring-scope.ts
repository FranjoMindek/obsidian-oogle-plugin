import { type App, ConfirmationModal } from "obsidian";
import type { RecurringScope } from "./recurring-event-changes.ts";

/**
 * Asks which occurrences of a repeating event an edit changes, like Google
 * Calendar. `undefined` when cancelled.
 */
export function askRecurringScope(
  app: App,
  { recurringScopes }: { recurringScopes: readonly RecurringScope[] },
): Promise<RecurringScope | undefined> {
  return new Promise((resolve) => {
    let recurringScope = recurringScopes[0];
    let chosen: RecurringScope | undefined;
    const content = createFragment((fragment) =>
      appendRecurringScopeChoices(fragment, {
        recurringScopes,
        onChange: (next) => {
          recurringScope = next;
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
            chosen = recurringScope;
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

/** Radio buttons for the recurring scopes, the first checked. */
export function appendRecurringScopeChoices(
  parentEl: DocumentFragment | HTMLElement,
  {
    recurringScopes,
    onChange,
  }: {
    recurringScopes: readonly RecurringScope[];
    onChange: (recurringScope: RecurringScope) => void;
  },
): void {
  const groupEl = parentEl.createDiv({
    cls: "oogle-scope-choices",
    attr: { role: "radiogroup", "aria-label": "Apply to" },
  });
  const name = `oogle-scope-${Math.random().toString(36).slice(2)}`;
  recurringScopes.forEach((recurringScope, index) => {
    const labelEl = groupEl.createEl("label", {
      cls: "oogle-confirm-checkbox",
    });
    const radioEl = labelEl.createEl("input", {
      attr: { type: "radio", name, value: recurringScope },
    });
    radioEl.checked = index === 0;
    radioEl.addEventListener("change", () => {
      if (radioEl.checked) onChange(recurringScope);
    });
    labelEl.appendText(RECURRING_SCOPE_LABELS[recurringScope]);
  });
}

const RECURRING_SCOPE_LABELS: Record<RecurringScope, string> = {
  this: "This event",
  following: "This and following events",
  all: "All events",
};
