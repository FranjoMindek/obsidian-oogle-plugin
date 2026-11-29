// TODO: research, suboptimal.
/**
 * Obsidian has no API to leave a settings page. Clicks the page's back
 * button, so it relies on Obsidian's markup and does nothing if that changes.
 */
export function clickSettingPageBackButton(fromEl: HTMLElement): void {
  for (let el = fromEl.parentElement; el; el = el.parentElement) {
    const back = el.querySelector<HTMLElement>(".setting-page-back-button");
    if (back) {
      back.click();
      return;
    }
  }
}

/** Google blocks sign in from embedded web views, so this opens the system browser. */
export function openUrlInSystemBrowser(url: string): void {
  window.open(url);
}
