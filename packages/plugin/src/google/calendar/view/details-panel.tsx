import { For, Match, Show, Switch } from "solid-js";
import type { TaskItem } from "../../tasks/task-items.ts";
import { tasksDueOn } from "../../tasks/task-items.ts";
import { useCalendar } from "./calendar-context.ts";
import { dayKey } from "./calendar-dates.ts";
import { allDayEventsOnDay, timedEventsOnDay } from "./calendar-events.ts";
import { calendarFormat } from "./calendar-format.ts";
import { DetailsHeader, IconRow, Section } from "./details/details-parts.tsx";
import { EventDetails } from "./details/event-details.tsx";
import { TaskDraftForm } from "./details/task-draft-form.tsx";
import { AllDayEventChip, EventRow } from "./event-chips.tsx";
import { withGoogleAccount } from "./google-links.ts";
import { TaskChip } from "./task-chip.tsx";

/**
 * The right column: the new event or task form while creating one, else the
 * selected task or event, editable, else the selected day's events and tasks.
 * A new draft (or switching its kind) remounts its form, which focuses the
 * title; edits only update it.
 */
export function DetailsPanel() {
  const calendar = useCalendar();
  return (
    <div class="oogle-calendar-details">
      <Switch fallback={<DayAgenda />}>
        <Match when={calendar.draftFormKey}>
          <Show when={calendar.draftFormKey} keyed>
            <Switch>
              <Match when={calendar.draftTask}>
                {(task) => <TaskDraftForm task={task()} />}
              </Match>
              <Match when={calendar.draftEvent}>
                {(draftEvent) => <EventDetails viewEvent={draftEvent()} />}
              </Match>
            </Switch>
          </Show>
        </Match>
        <Match when={calendar.selectionCount > 1}>
          <MultipleSelected />
        </Match>
        <Match when={calendar.selectedEvent}>
          {(viewEvent) => <EventDetails viewEvent={viewEvent()} />}
        </Match>
        <Match when={calendar.selectedTask}>
          {(task) => <TaskDetails task={task()} />}
        </Match>
      </Switch>
    </div>
  );
}

/**
 * Like Notion Calendar's event panel: a heading, the title, then icon rows.
 * Edits save when a field is left, then sync to Google like any edit.
 */
function TaskDetails(props: { task: TaskItem }) {
  const calendar = useCalendar();
  return (
    <>
      <DetailsHeader
        heading="Task"
        onClose={() => calendar.actions.selectTask(undefined)}
      />
      <div
        class="oogle-details-body"
        style={{ "--oogle-source-color": calendar.colorOfTask(props.task) }}
      >
        <input
          class="oogle-details-title"
          type="text"
          placeholder="Title"
          aria-label="Title"
          value={props.task.title}
          onChange={(event) =>
            calendar.actions.updateTask(props.task, {
              title: event.currentTarget.value,
            })
          }
        />
        <Section>
          <IconRow icon="circle-check">
            <label class="oogle-details-completed">
              <input
                type="checkbox"
                checked={props.task.completed}
                onChange={(event) =>
                  calendar.actions.updateTask(props.task, {
                    completed: event.currentTarget.checked,
                  })
                }
              />
              {props.task.completed ? "Done" : "Not done"}
            </label>
          </IconRow>
          <IconRow icon="calendar">
            <input
              class="oogle-details-due"
              type="date"
              aria-label="Due"
              value={props.task.due ?? ""}
              onChange={(event) =>
                calendar.actions.updateTask(props.task, {
                  due: event.currentTarget.value || null,
                })
              }
            />
          </IconRow>
        </Section>
        <Section>
          <IconRow icon="list-checks">
            <span class="oogle-details-list">
              {props.task.taskListTitle || "Untitled list"}
            </span>
          </IconRow>
          <IconRow icon="user">
            <span class="oogle-details-muted">{props.task.accountEmail}</span>
          </IconRow>
        </Section>
        <Section>
          <textarea
            class="oogle-details-description"
            placeholder="Add description"
            aria-label="Description"
            value={props.task.description}
            onChange={(event) =>
              calendar.actions.updateTask(props.task, {
                description: event.currentTarget.value,
              })
            }
          />
        </Section>
        <Section>
          <Show when={props.task.pendingInGoogle}>
            <div class="oogle-details-muted">
              {calendar.tasksSyncEnabled
                ? "Waiting to be created in Google Tasks."
                : "Turn on Sync Google Tasks in Oogle settings to create it in Google."}
            </div>
          </Show>
          <div class="oogle-details-actions">
            <button
              type="button"
              onClick={() => calendar.actions.openNote(props.task)}
            >
              Open note
            </button>
            <Show when={props.task.googleUrl}>
              {(googleUrl) => (
                <a
                  class="oogle-details-google-link"
                  href={withGoogleAccount(googleUrl(), props.task.accountEmail)}
                >
                  Open in Google Tasks
                </a>
              )}
            </Show>
          </div>
        </Section>
      </div>
    </>
  );
}

/** Several events and tasks picked with Cmd/Ctrl/Shift-click. */
function MultipleSelected() {
  const calendar = useCalendar();
  return (
    <>
      <DetailsHeader
        heading={`${calendar.selectionCount} selected`}
        onClose={() => calendar.actions.clearSelection()}
      />
      <div class="oogle-details-body">
        <Section>
          <div class="oogle-details-muted">
            Cmd/Ctrl-click to add or remove items. Right-click for actions.
          </div>
          <div class="oogle-details-actions">
            <button
              type="button"
              class={["mod-warning", "oogle-details-delete"]}
              onClick={() => calendar.actions.deleteSelected()}
            >
              Delete
            </button>
          </div>
        </Section>
      </div>
    </>
  );
}

/** The selected day's events and tasks, each group with a heading and count. */
function DayAgenda() {
  const calendar = useCalendar();
  const allDayEvents = () =>
    allDayEventsOnDay(calendar.visibleEvents, calendar.selectedDate);
  const timedEvents = () =>
    timedEventsOnDay(calendar.visibleEvents, calendar.selectedDate);
  const tasks = () =>
    tasksDueOn(calendar.visibleTasks, dayKey(calendar.selectedDate));
  const eventCount = () => allDayEvents().length + timedEvents().length;
  return (
    <>
      <DetailsHeader heading={calendarFormat.fullDate(calendar.selectedDate)} />
      <div class={["oogle-details-body", "oogle-day-agenda"]}>
        <Show when={eventCount() + tasks().length === 0}>
          <div class="oogle-empty-message">No events or tasks this day.</div>
        </Show>
        <Show when={eventCount() > 0}>
          <AgendaGroup name="Events" count={eventCount()} />
          <For each={allDayEvents()}>
            {(viewEvent) => <AllDayEventChip viewEvent={viewEvent} />}
          </For>
          <For each={timedEvents()}>
            {(viewEvent) => <EventRow viewEvent={viewEvent} />}
          </For>
        </Show>
        <Show when={tasks().length > 0}>
          <AgendaGroup name="Tasks" count={tasks().length} />
          <For each={tasks()}>{(task) => <TaskChip task={task} />}</For>
        </Show>
      </div>
    </>
  );
}

function AgendaGroup(props: { name: string; count: number }) {
  return (
    <div class="oogle-agenda-group-heading">
      <span>{props.name}</span>
      <span class="oogle-agenda-group-count">{props.count}</span>
    </div>
  );
}
