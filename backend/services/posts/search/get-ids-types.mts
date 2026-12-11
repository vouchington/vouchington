export type PostSearchCursorRow = {
  id: string
  vote_score?: string | number
  ranking_score?: string | number
  following_rank?: string | number
  hot_score?: string | number
}

export type PostSearchRow = PostSearchCursorRow & {
  post_type: string
  trending_score?: string | number
}
