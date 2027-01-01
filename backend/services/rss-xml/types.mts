export interface PostsFeedOptions {
  topicSlugs?: string[]
  postType?: string
  username?: string
  limit?: number
  after?: string
  apiKey?: string
}

export interface NewsFeedOptions {
  topicSlugs?: string[]
  sourceTopicSlugs?: string[]
  categoryTopicSlugs?: string[]
  limit?: number
  apiKey?: string
}
