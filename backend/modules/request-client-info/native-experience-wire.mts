type WireRecord = Record<string, unknown>

const LEGACY_POST_TYPE = 'data_point'

/** Map the released native post-search wire names before canonical request validation. */
export function normalizeNativeExperiencePostQuery(query: WireRecord): WireRecord {
  const {
    data_point_topic,
    data_point_vertical,
    data_point_result,
    data_point_credit_score_range,
    post_types,
    ...rest
  } = query
  return {
    ...rest,
    experience_topic: rest.experience_topic ?? data_point_topic,
    experience_template_key: rest.experience_template_key ?? data_point_vertical,
    experience_result: rest.experience_result ?? data_point_result,
    experience_credit_score_range:
      rest.experience_credit_score_range ?? data_point_credit_score_range,
    post_types:
      typeof post_types === 'string'
        ? post_types.split(',').map(mapPostTypeToken).join(',')
        : Array.isArray(post_types)
          ? post_types.map((value: unknown) =>
              typeof value === 'string' ? mapPostTypeToken(value) : value,
            )
          : post_types,
  }
}

export function normalizeNativeExperiencePostBody(body: unknown): unknown {
  if (!isRecord(body)) return body
  const { data_point_vertical, ...normalized } = body
  if (normalized.post_type === LEGACY_POST_TYPE) normalized.post_type = 'experience'
  if (normalized.experience_template_key === undefined && data_point_vertical !== undefined) {
    normalized.experience_template_key = data_point_vertical
  }
  return normalized
}

/** Shape known post fields without transforming author text or nested data. */
export function nativeExperiencePostResponse<T>(post: T): T {
  if (!isRecord(post)) return post
  const wire: WireRecord = post
  const { experience_template_key, ...compatible } = wire
  if (compatible.post_type === 'experience') {
    const details = compatible.structured_data
    const legacyTemplate =
      experience_template_key === 'bank_account' || experience_template_key === 'credit_card'
    if (isRecord(details)) {
      if (!legacyTemplate || details.attempt != null) {
        const { structured_data: _structuredData, ...discussion } = compatible
        return { ...discussion, post_type: 'discussion' } as T
      }
      compatible.structured_data = {
        ...details,
        vertical: experience_template_key,
        schema_version: 1,
      }
    }
    compatible.post_type = LEGACY_POST_TYPE
  }
  if (Object.hasOwn(post, 'experience_template_key')) {
    compatible.data_point_vertical = experience_template_key
  }
  return compatible as T
}

export function nativeExperiencePostsRecord<T extends WireRecord>(posts: T): T {
  return Object.fromEntries(
    Object.entries(posts).map(([id, post]) => [id, nativeExperiencePostResponse(post)]),
  ) as T
}

function isRecord(value: unknown): value is WireRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function mapPostTypeToken(value: string): string {
  const token = value.trim()
  return token === LEGACY_POST_TYPE ? value.replace(token, 'experience') : value
}
