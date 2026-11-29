/**
 * Google redirects here after consent. The page hands the result to the
 * plugin through Obsidian's URL scheme, which Google does not accept as a
 * redirect URI directly.
 */
export function callbackPage(url: URL): Response {
  const target = obsidianCallbackUrl(url);
  const failed = url.searchParams.has("error");
  return new Response(renderPage(target, failed), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      // The URL carries the authorization code, keep it out of referrers.
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function obsidianCallbackUrl(url: URL): string {
  const forwarded = new URLSearchParams();
  for (const name of FORWARDED_PARAMS) {
    const value = url.searchParams.get(name);
    if (value !== null) forwarded.set(name, value);
  }
  return `${OBSIDIAN_CALLBACK_URL}?${forwarded.toString()}`;
}

function renderPage(target: string, failed: boolean): string {
  const href = escapeHtml(target);
  const message = failed
    ? "Sign in didn't finish. Return to Obsidian to try again."
    : "Returning to Obsidian. If nothing happens, use the button below.";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0;url=${href}">
<title>Oogle sign in</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; margin: 0; display: grid; place-items: center; min-height: 100vh; padding: 0 16px; background: #fff; color: #222; }
  main { max-width: 360px; text-align: center; }
  a { display: inline-block; margin-top: 16px; padding: 10px 20px; border-radius: 8px; background: #7c3aed; color: #fff; text-decoration: none; }
  @media (prefers-color-scheme: dark) { body { background: #1e1e1e; color: #ddd; } }
</style>
</head>
<body>
<main>
<p>${message}</p>
<a href="${href}">Open Obsidian</a>
</main>
</body>
</html>
`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

const OBSIDIAN_CALLBACK_URL = "obsidian://oogle-auth";
const FORWARDED_PARAMS = ["code", "state", "error"];
