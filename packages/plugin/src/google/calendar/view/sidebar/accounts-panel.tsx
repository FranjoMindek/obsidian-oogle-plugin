import { For, Match, Show, Switch } from "solid-js";
import { useCalendar } from "../calendar-context.ts";
import type { CalendarViewAccount } from "../calendar-view-context.ts";
import {
  calendarSourceKey,
  taskListSourceKey,
} from "../calendar-view-state.ts";
import { Icon, ariaBoolean } from "../ui.tsx";

/**
 * Accounts with their calendars and task lists. Each account collapses; each
 * source can be hidden and recolored.
 */
export function AccountsPanel() {
  const calendar = useCalendar();
  return (
    <div class={["oogle-sidebar-section", "oogle-accounts"]}>
      <For
        each={calendar.accounts}
        fallback={
          <div class="oogle-empty-message">
            Connect a Google account in Oogle settings.
          </div>
        }
      >
        {(account) => <Account account={account} />}
      </For>
    </div>
  );
}

function Account(props: { account: CalendarViewAccount }) {
  const calendar = useCalendar();
  const collapsed = () =>
    calendar.state.collapsedAccountEmails.includes(props.account.email);
  return (
    <div class={["oogle-account", { "is-collapsed": collapsed() }]}>
      <button
        type="button"
        class="oogle-account-header"
        aria-expanded={ariaBoolean(!collapsed())}
        onClick={() =>
          calendar.actions.toggleAccountCollapsed(props.account.email)
        }
      >
        <span class="oogle-account-email">{props.account.email}</span>
        <Icon
          class="oogle-account-chevron"
          name={collapsed() ? "chevron-right" : "chevron-down"}
        />
      </button>
      <Show when={!collapsed()}>
        <div class="oogle-account-body">
          <div class="oogle-source-group-heading">Calendars</div>
          <Calendars account={props.account} />
          <div class="oogle-source-group-heading">Task lists</div>
          <For
            each={props.account.taskLists}
            fallback={<div class="oogle-empty-message">No synced tasks.</div>}
          >
            {(taskList) => (
              <Source
                sourceKey={taskListSourceKey(taskList.id)}
                name={taskList.title || "Untitled list"}
              />
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

function Calendars(props: { account: CalendarViewAccount }) {
  const status = () => props.account.calendars.status;
  const loadedCalendars = () =>
    props.account.calendars.status === "loaded"
      ? props.account.calendars.calendars
      : [];
  return (
    <Switch>
      <Match when={status() === "loading"}>
        <div class="oogle-empty-message">Loading…</div>
      </Match>
      <Match when={status() === "failed"}>
        <div class="oogle-empty-message">Couldn't load calendars.</div>
      </Match>
      <Match when={status() === "no-access"}>
        <div class="oogle-empty-message">
          Allow Calendar for this account in Oogle settings.
        </div>
      </Match>
      <Match when={status() === "loaded"}>
        <For each={loadedCalendars()}>
          {(googleCalendar) => (
            <Source
              sourceKey={calendarSourceKey({
                accountEmail: props.account.email,
                calendarId: googleCalendar.id,
              })}
              name={googleCalendar.summary}
            />
          )}
        </For>
      </Match>
    </Switch>
  );
}

/**
 * A calendar or task list, like Notion Calendar: the color square toggles
 * visibility, hidden ones are dimmed with an eye icon, and the color picker
 * shows on hover.
 */
function Source(props: { sourceKey: string; name: string }) {
  const calendar = useCalendar();
  const hidden = () => calendar.state.hiddenSources.includes(props.sourceKey);
  const color = () => calendar.colorOfSource(props.sourceKey);
  const toggle = () => calendar.actions.toggleSourceHidden(props.sourceKey);
  return (
    <div
      class={["oogle-source", { "is-hidden": hidden() }]}
      style={{ "--oogle-source-color": color() }}
    >
      <button
        type="button"
        class="oogle-source-swatch"
        role="checkbox"
        aria-checked={ariaBoolean(!hidden())}
        aria-label={`Show ${props.name}`}
        onClick={toggle}
      >
        <Show when={!hidden()}>
          <Icon name="check" />
        </Show>
      </button>
      <span class="oogle-source-name" onClick={toggle}>
        {props.name}
      </span>
      <input
        class="oogle-source-color"
        type="color"
        aria-label={`Color of ${props.name}`}
        value={color()}
        onChange={(event) =>
          calendar.actions.setSourceColor(
            props.sourceKey,
            event.currentTarget.value,
          )
        }
      />
      <button
        type="button"
        class={["clickable-icon", "oogle-source-visibility"]}
        aria-label={hidden() ? `Show ${props.name}` : `Hide ${props.name}`}
        onClick={toggle}
      >
        <Icon name={hidden() ? "eye-off" : "eye"} />
      </button>
    </div>
  );
}
