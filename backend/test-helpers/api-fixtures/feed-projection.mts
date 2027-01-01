type FixtureTopic = {
  aliases: unknown
  created_by: unknown
  updated_by: unknown
  hostname: unknown
  hero_image_id: unknown
  logo_image_id: unknown
}

// The RSS views embed topics without their author and hostname joins.
export function embeddedFeedTopic<T extends FixtureTopic>(row: T) {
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

// An item names its feed's topic and its categories' topics with these fields only.
export function feedItemTopic({
  id,
  name,
  slug,
  topic_type,
}: {
  id: string
  name: string
  slug: string
  topic_type: string
}) {
  return { id, name, slug, topic_type }
}
