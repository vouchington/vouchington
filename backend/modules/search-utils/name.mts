import sql, { type SQLStatement } from 'sql-template-strings'

type NameColumn = 't.name' | 't.slug' | 'rss_feeds.title' | 'user_lists.name' | 'c.name' | 'c.slug'

function folded(column: NameColumn): SQLStatement {
  return sql`fn_fold_name(`.append(column).append(')')
}

export function splitNameSearchWords(query: string): string[] {
  const trimmed = query.trim()
  return trimmed ? trimmed.normalize('NFC').split(/\s+/u) : []
}

// The leading space in fn_fold_name supplies a padded trigram even for a single
// initial. Keep punctuation-only terms literal alongside an indexable word.
export function nameMatches(
  column: NameColumn,
  query: string,
  limit: number,
  options: {
    keyed?: boolean
    description?: (word: string) => { match: SQLStatement; stopWord: SQLStatement }
  } = {},
): SQLStatement {
  const words = splitNameSearchWords(query)
  if (
    words.length === 0 ||
    words.length > limit ||
    (!options.keyed && !/[\p{L}\p{N}]/u.test(query))
  )
    return sql`FALSE`
  const names = sql`(`
  const mixed = sql`(`
  const descriptions = sql`(`
  for (const [index, word] of words.entries()) {
    const match = wordMatch(column, word)
    if (index) names.append(' AND ')
    names.append(match)
    if (!options.description) continue
    const { match: description, stopWord } = options.description(word)
    if (index) {
      descriptions.append(' OR ')
      mixed.append(' AND ')
    }
    descriptions.append(description)
    mixed.append('(').append(match).append(' OR ').append(description)
    // Stop words can be skipped only in the branch with a real description hit.
    if (/^[\p{L}]+$/u.test(word)) mixed.append(' OR ').append(stopWord)
    mixed.append(')')
  }
  names.append(')')
  if (!options.description) return names
  descriptions.append(')')
  if (words.length === 1)
    return sql`(`.append(names).append(' OR ').append(descriptions).append(')')
  // Keep the all-name conjunction together for GIN. A split match must
  // hit the description at least once before checking every term.
  return sql`(`
    .append(names)
    .append(' OR (')
    .append(descriptions)
    .append(' AND ')
    .append(mixed)
    .append(')))')
}

// unaccent can turn full-width punctuation into LIKE syntax. Escape the folded text.
function foldedPattern(value: string): SQLStatement {
  return sql`regexp_replace(fn_fold_name(${value}), '([%_\\\\])', '\\\\\\1', 'g')`
}

function wordMatch(column: NameColumn, word: string): SQLStatement {
  const initial = /^(?:[\p{L}\p{N}]\p{M}*){1,2}(?:[^\p{L}\p{N}\p{M}]|$)/u.test(word)
  const pattern = foldedPattern(word)
  return folded(column)
    .append(" LIKE '%' || ")
    .append(initial ? pattern : sql`substr(`.append(pattern).append(', 2)'))
    .append(" || '%'")
}

function namePrefix(column: NameColumn, query: string): SQLStatement {
  return folded(column).append(' LIKE ').append(foldedPattern(query.trim())).append(" || '%'")
}

export function nameRank(column: NameColumn, query: string, slug?: 't.slug'): SQLStatement {
  const rank = sql`CASE WHEN `
    .append(folded(column))
    .append(sql` = fn_fold_name(${query.trim()}) THEN 0 WHEN `)
    .append(namePrefix(column, query))
  if (slug) rank.append(' OR ').append(namePrefix(slug, query))
  return rank.append(' THEN 1 ELSE 2 END')
}
