/**
 * A Google web link that opens in the given account. Without it, Google
 * uses the browser's default account, which may not have the event or task.
 */
export function withGoogleAccount(link: string, accountEmail: string): string {
  try {
    const url = new URL(link);
    url.searchParams.set("authuser", accountEmail);
    return url.href;
  } catch {
    return link;
  }
}
