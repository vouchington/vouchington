import { changedFields } from '@/lib/changed-fields'
import type { TopicRecommendationMutationInput } from '@/lib/api/client/topic-recommendations'
import type { Post } from '@/types/posts'
import { getFormText } from '@/lib/form-data'

export function readTopicRecommendationFormValues(formData: FormData) {
  return {
    title: (getFormText(formData, 'title') ?? '').trim(),
    markdown: (getFormText(formData, 'markdown') ?? '').trim(),
    topic_title: (getFormText(formData, 'topic_title') ?? '').trim(),
    topic_slug: (getFormText(formData, 'topic_slug') ?? '').trim(),
    topic_markdown: (getFormText(formData, 'topic_markdown') ?? '').trim(),
    topic_hostname: (getFormText(formData, 'topic_hostname') ?? '').trim(),
    topic_hostnames: getFormText(formData, 'topic_hostnames') ?? '',
    topic_type: (getFormText(formData, 'topic_type') ?? 'topic').trim(),
    example_referral_link: (getFormText(formData, 'example_referral_link') ?? '').trim(),
    landing_page_urls: (getFormText(formData, 'landing_page_urls') ?? '').trim(),
  }
}

function aliasesToText(aliases?: string[] | null): string {
  return aliases?.join('\n') ?? ''
}

function hostnamesToText(hostnames?: Array<{ hostname: string }> | null): string {
  return hostnames?.map(hostname => hostname.hostname).join('\n') ?? ''
}

function parseAliases(text: string): string[] {
  return text.split('\n').flatMap(alias => (alias.trim() ? [alias.trim()] : []))
}

function parseHostnames(text: string): string[] {
  return text.split('\n').flatMap(hostname => (hostname.trim() ? [hostname.trim()] : []))
}

function parseLandingPageUrls(text: string): string[] {
  return text.split('\n').flatMap(url => (url.trim() ? [url.trim()] : []))
}

function landingPageUrlsToText(urls?: string[] | null): string {
  return urls?.join('\n') ?? ''
}

export function buildTopicRecommendationMutationInput(input: {
  title: string
  markdown: string
  topic_title: string
  topic_slug: string
  topic_markdown: string
  topic_hostname: string
  topic_hostnames: string
  topic_aliases: string
  topic_type: string
  example_referral_link: string
  landing_page_urls: string
}): TopicRecommendationMutationInput {
  return {
    title: input.title || undefined,
    markdown: input.markdown,
    ...buildTopicRecommendationFieldsPayload(input),
  }
}

export function buildTopicRecommendationFieldsPayload(input: {
  topic_title: string
  topic_slug: string
  topic_markdown: string
  topic_hostname: string
  topic_hostnames: string
  topic_aliases: string
  topic_type: string
  example_referral_link: string
  landing_page_urls: string
}) {
  return {
    topic_title: input.topic_title,
    topic_slug: input.topic_slug,
    topic_markdown: input.topic_markdown || undefined,
    topic_hostname: input.topic_hostname || undefined,
    topic_hostnames: parseHostnames(input.topic_hostnames),
    topic_aliases: parseAliases(input.topic_aliases),
    topic_type: input.topic_type as 'topic' | 'referral_program' | 'card',
    example_referral_link: input.example_referral_link.trim() || undefined,
    landing_page_urls: parseLandingPageUrls(input.landing_page_urls),
  }
}

// JSON drops undefined, so represent intentional text clears only in PATCH.
export function recommendationPatch(
  saved: Partial<TopicRecommendationMutationInput>,
  draft: Partial<TopicRecommendationMutationInput>,
  unconfirmed?: ReadonlySet<string>,
) {
  const changes = changedFields(saved, draft, unconfirmed)
  for (const key of ['topic_markdown', 'topic_hostname', 'example_referral_link'] as const) {
    if (Object.hasOwn(changes, key) && changes[key] === undefined) changes[key] = ''
  }
  return changes
}

export function recommendationSnapshot(
  recommendation: Pick<Post, 'title' | 'markdown' | 'topic_recommendation'> | undefined,
  accepted: boolean,
  initialType?: 'topic' | 'referral_program' | 'card',
) {
  return { defaults: getRecommendationFormDefaults(recommendation, initialType), accepted }
}

export function getRecommendationFormDefaults(
  recommendation?: Pick<Post, 'title' | 'markdown' | 'topic_recommendation'>,
  initialType?: 'topic' | 'referral_program' | 'card',
) {
  return {
    title: recommendation?.title ?? '',
    markdown: recommendation?.markdown ?? '',
    topic_title: recommendation?.topic_recommendation?.topic_title ?? '',
    topic_slug: recommendation?.topic_recommendation?.topic_slug ?? '',
    topic_markdown: recommendation?.topic_recommendation?.topic_markdown ?? '',
    topic_hostname: recommendation?.topic_recommendation?.hostname?.hostname ?? '',
    topic_hostnames: hostnamesToText(recommendation?.topic_recommendation?.hostnames),
    topic_aliases: aliasesToText(recommendation?.topic_recommendation?.aliases),
    topic_type: recommendation?.topic_recommendation?.topic_type ?? initialType ?? 'topic',
    example_referral_link: recommendation?.topic_recommendation?.example_referral_link ?? '',
    landing_page_urls: landingPageUrlsToText(
      recommendation?.topic_recommendation?.landing_page_urls,
    ),
  }
}
