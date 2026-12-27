import { searchParamsConfig, searchParamsMaxValues } from './config.mts'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'
import sql, { type SQLStatement } from 'sql-template-strings'
import { escapeLikePattern } from './like.mts'

type NameColumn = 't.name' | 't.slug' | 'rss_feeds.title' | 'user_lists.name' | 'c.name'

function folded(column: NameColumn): SQLStatement {
  return sql`fn_fold_name(`.append(column).append(')')
}

// The leading space in fn_fold_name supplies a padded trigram even for a single
// initial. Keep punctuation-only terms literal alongside an indexable word.
export function nameMatches(
  column: NameColumn,
  query: string,
  options: { keyed?: boolean; description?: SQLStatement } = {},
): SQLStatement {
  const words = query.trim().normalize('NFC').split(/\s+/u)
  const limit = getBoundedPositiveIntegerField(searchParamsConfig, 'max_name_words', {
    defaultValue: searchParamsMaxValues.max_name_words,
    maxValue: searchParamsMaxValues.max_name_words,
  })
  if (words.length > limit || !query.trim() || (!options.keyed && !/[\p{L}\p{N}]/u.test(query)))
    return sql`FALSE`
  const condition = sql`(`
  for (const [index, word] of words.entries()) {
    if (index) condition.append(' AND ')
    const initial = /^[\p{L}\p{N}]{1,2}(?:[^\p{L}\p{N}]|$)/u.test(word)
    const pattern = sql`fn_fold_name(${escapeLikePattern(word)})`
    condition
      .append(folded(column))
      .append(" LIKE '%' || ")
      .append(initial ? pattern : sql`substr(`.append(pattern).append(', 2)'))
      .append(" || '%'")
  }
  if (options.description) condition.append(' OR ').append(options.description)
  return condition.append(')')
}

function namePrefix(column: NameColumn, query: string): SQLStatement {
  return folded(column).append(sql` LIKE fn_fold_name(${escapeLikePattern(query.trim())}) || '%'`)
}

export function nameRank(column: NameColumn, query: string, slug?: 't.slug'): SQLStatement {
  const rank = sql`CASE WHEN `
    .append(folded(column))
    .append(sql` = fn_fold_name(${query.trim()}) THEN 0 WHEN `)
    .append(namePrefix(column, query))
  if (slug) rank.append(' OR ').append(namePrefix(slug, query))
  return rank.append(' THEN 1 ELSE 2 END')
}
