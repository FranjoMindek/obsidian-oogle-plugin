import { For, onSettled, Show } from "solid-js";
import { useCalendar } from "../calendar-context.ts";
import type { DraftTask } from "../calendar-view-context.ts";
import {
  DetailsHeader,
  DraftKindSwitch,
  IconRow,
  Section,
} from "./details-parts.tsx";

/**
 * The new task form: title, due date, task list and description. Creating
 * writes a task note; Tasks sync creates the Google task from it.
 */
export function TaskDraftForm(props: { task: DraftTask }) {
  const calendar = useCalendar();
  let titleEl: HTMLInputElement | undefined;
  let descriptionEl: HTMLTextAreaElement | undefined;
  onSettled(() => titleEl?.focus());

  const create = () =>
    calendar.actions.createDraftTask({
      title: titleEl?.value ?? props.task.title,
      description: descriptionEl?.value ?? props.task.description,
    });

  return (
    <>
      <DetailsHeader
        heading="New task"
        onClose={() => calendar.actions.cancelDraft()}
      />
      <DraftKindSwitch />
      <div class="oogle-details-body">
        <input
          class="oogle-details-title"
          type="text"
          placeholder="Title"
          aria-label="Title"
          value={props.task.title}
          ref={(element) => {
            titleEl = element;
          }}
          onChange={(event) =>
            calendar.actions.updateDraftTask({
              title: event.currentTarget.value,
            })
          }
          onKeyDown={(event) => {
            if (event.key === "Enter" && calendar.tasksSyncEnabled) create();
          }}
        />
        <Section>
          <IconRow icon="calendar">
            <input
              class="oogle-details-due"
              type="date"
              aria-label="Due"
              value={props.task.due ?? ""}
              onChange={(event) =>
                calendar.actions.updateDraftTask({
                  due: event.currentTarget.value || null,
                })
              }
            />
          </IconRow>
          <IconRow icon="list-checks">
            <TaskListPicker task={props.task} />
          </IconRow>
        </Section>
        <Section>
          <textarea
            class="oogle-details-description"
            placeholder="Add description"
            aria-label="Description"
            value={props.task.description}
            ref={(element) => {
              descriptionEl = element;
            }}
            onChange={(event) =>
              calendar.actions.updateDraftTask({
                description: event.currentTarget.value,
              })
            }
          />
        </Section>
        <Section>
          <Show when={!calendar.tasksSyncEnabled}>
            <div class="oogle-details-muted">
              Turn on Sync Google Tasks in Oogle settings to create tasks.
            </div>
          </Show>
          <div class="oogle-details-actions">
            <button
              type="button"
              class="mod-cta"
              disabled={!calendar.tasksSyncEnabled}
              onClick={create}
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => calendar.actions.cancelDraft()}
            >
              Cancel
            </button>
          </div>
        </Section>
      </div>
    </>
  );
}

/** Lists from Google of every account with Tasks access. */
function TaskListPicker(props: { task: DraftTask }) {
  const calendar = useCalendar();
  const choices = () => calendar.taskListChoices;
  const severalAccounts = () =>
    new Set((choices() ?? []).map(({ accountEmail }) => accountEmail)).size > 1;
  return (
    <Show
      when={choices()}
      fallback={<span class="oogle-details-muted">Loading lists…</span>}
    >
      {(loadedChoices) => (
        <Show
          when={loadedChoices().length > 0}
          fallback={
            <span class="oogle-details-muted">
              No task lists. Allow Tasks for an account in Oogle settings.
            </span>
          }
        >
          <select
            class="dropdown"
            aria-label="Task list"
            value={props.task.taskListKey}
            onChange={(event) =>
              calendar.actions.updateDraftTask({
                taskListKey: event.currentTarget.value,
              })
            }
          >
            <For each={loadedChoices()}>
              {(choice) => (
                <option
                  value={choice.key}
                  selected={choice.key === props.task.taskListKey}
                >
                  {severalAccounts()
                    ? `${choice.taskList.title} (${choice.accountEmail})`
                    : choice.taskList.title}
                </option>
              )}
            </For>
          </select>
        </Show>
      )}
    </Show>
  );
}
