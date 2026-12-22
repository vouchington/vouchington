import { isSlug } from '@ts-shared/utils/slugs'

/** The server trims and lowercases the slug before it checks it. An empty field is not an error yet. */
export function isAllowedSlug(value: string): boolean {
  const slug = value.trim().toLowerCase()
  return slug === '' || isSlug(slug)
}
