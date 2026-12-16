import { isSlug } from '@ts-shared/utils/slugs'
import { topicTypes } from '../backend/types/entities/topic.mts'

import { feedFieldFailures } from './seed-topic-csv-feed.mts'

const VALID_TOPIC_TYPES = new Set(Object.keys(topicTypes))
const VALID_EXTENSIONS = new Set(['spending_category', 'retailer'])

type TopicRow = Record<string, string>

const REQUIRED_COLUMNS = ['name', 'slug', 'topic_type'] as const

export function splitTopicTokens(value: string | undefined): string[] {
  if (!value?.trim()) return []
  return value.split('|').flatMap(token => {
    const trimmed = token.trim()
    return trimmed ? [trimmed] : []
  })
}

export function* topicFileFailures(
  file: string,
  rows: readonly TopicRow[],
  globalSlugs: ReadonlySet<string>,
  slugToType: ReadonlyMap<string, string>,
  slugToFile: Map<string, string>,
  referralSeen: Map<string, string>,
): Generator<string> {
  const headerRow = rows[0]
  if (!headerRow) {
    yield `${file}: has no rows`
    return
  }
  const columns = Object.keys(headerRow)
  for (const required of REQUIRED_COLUMNS) {
    if (!columns.includes(required)) yield `${file}: missing column ${required}`
  }

  const seenInFile = new Set<string>()
  for (const row of rows) {
    yield* topicRowFailures(
      file,
      row,
      globalSlugs,
      slugToType,
      slugToFile,
      referralSeen,
      seenInFile,
    )
  }
}

function* topicRowFailures(
  file: string,
  row: TopicRow,
  globalSlugs: ReadonlySet<string>,
  slugToType: ReadonlyMap<string, string>,
  slugToFile: Map<string, string>,
  referralSeen: Map<string, string>,
  seenInFile: Set<string>,
): Generator<string> {
  const slug = row.slug ?? ''
  const name = row.name?.trim() ?? ''
  const topicType = row.topic_type ?? ''
  if (!isSlug(slug)) yield `${file}: slug "${slug}" is invalid`
  if (seenInFile.has(slug)) yield `${file}: duplicate slug "${slug}"`
  seenInFile.add(slug)
  if (name.length < 1 || name.length > 200) {
    yield `${file}: slug "${slug}" name length ${name.length}`
  }
  if (!VALID_TOPIC_TYPES.has(topicType)) {
    yield `${file}: slug "${slug}" topic_type "${topicType}" is invalid`
  }
  yield* parentFailures(file, row, slug, topicType, globalSlugs, slugToType)
  for (const extension of splitTopicTokens(row.extensions)) {
    if (!VALID_EXTENSIONS.has(extension)) {
      yield `${file}: slug "${slug}" extension "${extension}" is invalid`
    }
  }
  yield* feedFieldFailures(file, row, slug, name)
  yield* identityFailures(file, row, slug, name, globalSlugs, slugToFile, referralSeen)
}

function* parentFailures(
  file: string,
  row: TopicRow,
  slug: string,
  topicType: string,
  globalSlugs: ReadonlySet<string>,
  slugToType: ReadonlyMap<string, string>,
): Generator<string> {
  for (const parent of splitTopicTokens(row.parent_slugs)) {
    if (!globalSlugs.has(parent)) {
      yield `${file}: slug "${slug}" parent_slugs -> "${parent}"`
    }
    if (topicType === 'rss_feed' && slugToType.get(parent) === 'rss_feed') {
      yield `${file}: "${slug}" parent "${parent}" is also rss_feed`
    }
  }
}

function* identityFailures(
  file: string,
  row: TopicRow,
  slug: string,
  name: string,
  globalSlugs: ReadonlySet<string>,
  slugToFile: Map<string, string>,
  referralSeen: Map<string, string>,
): Generator<string> {
  const existing = slugToFile.get(slug)
  if (existing) yield `"${slug}" in both ${existing} and ${file}`
  else slugToFile.set(slug, file)
  for (const alias of splitTopicTokens(row.aliases)) {
    const lower = alias.toLowerCase()
    if (globalSlugs.has(lower) && lower !== slug) {
      yield `${file}: alias "${alias}" of "${slug}" collides with slug "${lower}"`
    }
  }
  const referral = row.referral_validation_slug?.trim()
  if (referral) {
    const prior = referralSeen.get(referral)
    if (prior) {
      yield `referral_validation_slug "${referral}" in both ${prior} and ${file}`
    } else referralSeen.set(referral, file)
  }
  const company = row.referral_company_slug?.trim()
  if (company && !globalSlugs.has(company)) {
    yield `${file}: referral_company_slug "${company}" for "${slug}" not found in any topic CSV`
  }
  if (row.topic_type === 'referral_program' && !name.endsWith('Referral Program')) {
    yield `${file}: "${slug}" name "${row.name}" does not end with "Referral Program"`
  }
}
