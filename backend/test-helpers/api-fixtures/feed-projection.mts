import type { topic } from './data.mts'

// The RSS views embed topics without their author and hostname joins.
export function embeddedFeedTopic(row: typeof topic) {
  const {
    aliases: _aliases,
    created_by: _creator,
    updated_by: _editor,
    hostname: _hostname,
    ...embeddedTopic
  } = row
  return {
    ...embeddedTopic,
    hero_image_placement: null,
    logo_image_placement: null,
    experience_template_key: null,
  }
}

export const feedUrl = {
  __entity_type: 'url',
  id: 'feed-url-1',
  hostname: {
    __entity_type: 'hostname',
    id: 'feed-hostname-1',
    hostname: 'example.com',
    topic_id: null,
  },
  canonical_url_id: null,
  url: 'https://example.com/feed.xml',
  pathname: '/feed.xml',
  search_params: {},
}

export function feedCategoryTopic(row: typeof topic) {
  const {
    hero_image_id: _hero,
    hero_image_placement: _heroPlacement,
    logo_image_id: _logo,
    logo_image_placement: _logoPlacement,
    ...category
  } = embeddedFeedTopic(row)
  return { ...category, name: 'Tech', slug: 'tech' }
}
