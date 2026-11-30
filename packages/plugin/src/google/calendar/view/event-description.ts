/**
 * Google Calendar descriptions are often HTML. Views show them formatted;
 * editing turns them into plain text, which Google also accepts.
 */

export function descriptionHasHtml(description: string): boolean {
  return /<\/?[a-z][\s\S]*?>/i.test(description);
}

/**
 * Line breaks for `br` and block ends, `- ` for list items, and links as
 * `text (url)` so the target isn't lost.
 */
export function htmlToPlainText(html: string): string {
  return decodeEntities(
    html
      .replace(
        /<a\s[^>]*href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi,
        (_, href: string, text: string) => {
          const label = text.replace(/<[^>]+>/g, "").trim();
          return label && label !== href ? `${label} (${href})` : href;
        },
      )
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<\/(p|div|li|ul|ol|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}
