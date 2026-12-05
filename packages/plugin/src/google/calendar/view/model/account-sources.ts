import { flush } from "solid-js";
import { reportFailure } from "../../../../obsidian/report-failure.ts";
import type { GoogleTaskList } from "../../../tasks/google-tasks-client.ts";
import { GoogleTasksClient } from "../../../tasks/google-tasks-client.ts";
import { GoogleCalendarClient } from "../../google-calendar-client.ts";
import type { CalendarsOfAccount } from "../calendar-view-context.ts";
import type { CalendarModelDeps, CalendarState } from "./calendar-state.ts";
import type { DraftActions } from "./draft-actions.ts";

/** Loads the calendars and task lists of the connected accounts. */
export function createAccountSources(
  state: CalendarState,
  drafts: DraftActions,
  { googleAccountManager }: CalendarModelDeps,
) {
  const loadCalendars = async () => {
    const byAccount = new Map<string, CalendarsOfAccount>();
    for (const { email, access } of googleAccountManager.connectedAccounts) {
      if (access.calendar !== "ready") {
        byAccount.set(email, { status: "no-access" });
      }
    }
    await Promise.all(
      googleAccountManager
        .accountsWithAccessTo("calendar")
        .map(async (account) => {
          try {
            const calendars = await new GoogleCalendarClient(
              account,
            ).listCalendars();
            byAccount.set(account.email, { status: "loaded", calendars });
          } catch (error) {
            reportFailure(error, {
              action: `loading calendars of ${account.email}`,
            });
            byAccount.set(account.email, { status: "failed" });
          }
        }),
    );
    state.setCalendarsByAccountEmail(byAccount);
  };

  const loadTaskLists = async () => {
    const byAccount = new Map<string, GoogleTaskList[]>();
    await Promise.all(
      googleAccountManager
        .accountsWithAccessTo("tasks")
        .map(async (account) => {
          try {
            byAccount.set(
              account.email,
              await new GoogleTasksClient(account).listTaskLists(),
            );
          } catch (error) {
            reportFailure(error, {
              action: `loading task lists of ${account.email}`,
            });
          }
        }),
    );
    state.setTaskListsByAccountEmail(byAccount);
    flush();
    drafts.fillMissingTaskList();
  };

  /** Loads both; settles once they are in. */
  const loadAll = () =>
    Promise.all([loadCalendars(), loadTaskLists()]).then(() => flush());

  return { loadAll };
}
