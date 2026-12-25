const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'

/** Links our own copy to a page of the site. */
export function markdownLink({ href, label }: { href: string; label: string }): string {
  return `[${label}](${new URL(href, siteOrigin).href})`
}

/** Links text a member wrote, so a bracket, backtick, angle bracket or line break in it shows as written. */
export function linkUserText(label: string, url: string): string {
  const escaped = label.replaceAll(/\s+/g, ' ').replaceAll(/[\\[\]`<]/g, String.raw`\$&`)
  return `[${escaped}](${url})`
}
