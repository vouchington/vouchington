export type ReconciledEntityType =
  | 'user'
  | 'topic'
  | 'post_created'
  | 'post_updated'
  | 'post_deleted'
  | 'image'
  | 'url'
  | 'profile_link'
  | 'community'
  | 'rss_feed_item'
  | 'api_key'
  | 'blocklisted_domain'
  | 'embedding'
  | 'post_slug'
  | 'url_hostname'
  | 'topic_alias'
  | 'reporting_growth'
  | 'reporting_workload'

export type EntityReconciliationCandidate = {
  entityType: ReconciledEntityType
  entityId: string
  changedAtEpochUs: string
  changeId?: string
  contentChanged?: boolean
  referrerId?: string
  createdInWindow?: boolean
  communityInvalidation?: {
    xmin: string
    updatedAt: string
    upperBoundMembershipId: string | null
  }
}

export type EntityReconciliationWindow = {
  start: Date
  end: Date
}

export type EntityReconciliationRow = {
  entity_type: EntityReconciliationCandidate['entityType']
  entity_id: string
  changed_at_epoch_us: string
  change_id: string | null
  details: Record<string, unknown> | null
}
