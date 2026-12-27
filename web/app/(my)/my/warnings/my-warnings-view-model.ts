import type { UserWarningItem } from '@/lib/api/client/warnings'

export interface MyWarningViewModel {
  id: string
  communityName: string | null
  communitySlug: string | null
  createdAt: string
  publicMessage: string | null
}

export function projectMyWarnings(warnings: readonly UserWarningItem[]): MyWarningViewModel[] {
  return warnings.map(warning => ({
    id: warning.id,
    communityName: warning.community_name ?? null,
    communitySlug: warning.community_slug,
    createdAt: warning.created_at,
    publicMessage: warning.public_message,
  }))
}
