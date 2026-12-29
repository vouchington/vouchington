import { timestamp } from './data.mts'

// A hidden rating can leave a gap in the order indexes of the visible snapshot.
export const visibleRatings = [
  {
    id: '70000000-0000-7000-8000-000000005510',
    name: 'Rail',
    slug: 'rail',
    rating: 4,
    order_index: 0,
  },
  {
    id: '70000000-0000-7000-8000-000000005511',
    name: 'Ferry',
    slug: 'ferry',
    rating: 2,
    order_index: 2,
  },
].map(({ id, name, slug, rating, order_index }) => ({
  topic_id: id,
  rating,
  order_index,
  category_slug: null,
  updated_at: timestamp,
  topic: {
    __entity_type: 'topic',
    id,
    name,
    slug,
    markdown: '',
    topic_type: 'topic',
    is_noindexed: false,
    should_allow_reviews: true,
    created_at: timestamp,
    hostname_id: null,
    homepage_url_id: null,
    logo_image_id: null,
    hero_image_id: null,
    logo_image_placement: null,
    hero_image_placement: null,
    rewards_program_id: null,
    referral_program_id: null,
    referral_program_slug: null,
    lingua_rs_detected_language: null,
    experience_template_key: null,
  },
}))
