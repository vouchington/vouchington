export type StoryChoiceGoldenArticle = {
  feedTitle: string
  publishedAt: string
  title: string
  body: string
}

export type StoryChoiceGoldenFixture = {
  id: string
  rationale: string
  incoming: StoryChoiceGoldenArticle
  candidates: readonly (StoryChoiceGoldenArticle & { key: string })[]
  /** A candidate key, or `none` when the incoming article belongs to none of them. */
  expected: string
}

function article(
  feedTitle: string,
  date: string,
  title: string,
  body: string,
): StoryChoiceGoldenArticle {
  return { feedTitle, publishedAt: `${date}T09:00:00.000Z`, title, body }
}

/** Keys take the shape live clustering gives a standalone feed item. */
export function storyChoiceGoldenKey(number: number): string {
  return `rss_feed_item:019c64e6-f720-7863-b000-${String(number).padStart(12, '0')}`
}

export function storyChoiceGolden(
  id: string,
  {
    incoming,
    candidates,
    match,
    rationale,
  }: {
    incoming: Parameters<typeof article>
    candidates: Parameters<typeof article>[]
    /** Position of the matching candidate, or null for `none`. */
    match: number | null
    rationale: string
  },
): StoryChoiceGoldenFixture {
  return {
    id,
    rationale,
    incoming: article(...incoming),
    candidates: candidates.map((candidate, index) => ({
      key: storyChoiceGoldenKey(index + 1),
      ...article(...candidate),
    })),
    expected: match === null ? 'none' : storyChoiceGoldenKey(match + 1),
  }
}
