/** Splits the name of a source's topic, "Title (https://...)", into its parts. */
export function parseSourceTopicName(name: string): { title: string; url: string | null } {
  // Match terminated URL: "Title (https://...)" or "(https://...)". The URL may hold parens, and
  // spaces when an import supplied them; a space before a paren means the link was part of the title.
  const terminatedMatch = /^([\s\S]*?)\((https?:\/\/(?:\S| (?!\())*)\)\s*$/.exec(name)
  if (terminatedMatch) {
    return { title: terminatedMatch[1]!.trim(), url: terminatedMatch[2]! }
  }
  // Match truncated URL where closing paren was lost to 255-char truncation
  const truncatedMatch = /^([\s\S]*?)\((https?:\/\/\S*)$/.exec(name)
  if (truncatedMatch) {
    return { title: truncatedMatch[1]!.trim(), url: truncatedMatch[2]! }
  }
  return { title: name, url: null }
}

/** A source's own title, or the one in its topic's name. Empty when neither has one. */
export function getSourceTitle(title: string | null | undefined, topicName: string): string {
  return title?.trim() || parseSourceTopicName(topicName).title
}
