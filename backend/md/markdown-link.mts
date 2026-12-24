/** Links text a member wrote, so a bracket or line break in it cannot end the label early. */
export function linkUserText(label: string, url: string): string {
  const escaped = label.replaceAll(/\s+/g, ' ').replaceAll(/[\\[\]]/g, String.raw`\$&`)
  return `[${escaped}](${url})`
}
