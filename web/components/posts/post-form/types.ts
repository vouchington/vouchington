import type {
  ExperienceTemplateKey,
  ReviewLinkedExperience,
} from '@voucha/types/entities/experience'
import type { Post, PostBroadcast, PostPrivacy, PostType } from '@/types/posts'
import type { FinancialProfile } from '@/types/my'
import type { MyExperienceSubjectsResponseBody, PostResponseBody } from '@/types/api-responses'
import type { Topic } from '@/types/topics'

export interface RelatedUrl {
  id: string
  url: string
}

export interface PostFormProps {
  postType: PostType
  post?: Post
  initialRelatedUrls?: RelatedUrl[]
  userFinancialProfile?: FinancialProfile | null
  initialFinancialProfileLoadFailed?: boolean
  currentUserId?: string
  currentUserName?: string
  experienceSubjectOptions?: MyExperienceSubjectsResponseBody['results']
  canManageExperienceProfile?: boolean
  experienceProfileSubject?: PostResponseBody['experience_subject']
  isAdmin?: boolean
  initialReviewTopic?: { id: string; name: string }
  initialReviewExperiences?: Record<'anonymous' | 'named', ReviewLinkedExperience[]>
  initialReviewExperienceCount?: number
  initialExperienceTopic?: {
    id: string
    name: string
    vertical: ExperienceTemplateKey | null
    topicType?: Topic['topic_type']
  }
  initialExperienceTemplateKey?: ExperienceTemplateKey
  experienceFollowUp?: { id: string; isAnonymous: boolean }
  initialDiscussionCategories?: Array<{ id: string; name: string; hashtag?: string }>
  communityId?: string
  communitySlug?: string
  communityVisibility?: 'public' | 'private'
  communityPendingRedirectPath?: string
  initialCommunitySlug?: string
  communityOptions?: CommunityPostOption[]
  onSubmitted?: (href: string) => void
}

export interface AudienceDefaults {
  initialBroadcast: PostBroadcast
  initialPrivacy: PostPrivacy
  isCommunityPost: boolean
  isPrivateCommunityPost: boolean
}

export interface CommunityPostOption {
  id: string
  name: string
  slug: string
  visibility: 'public' | 'private'
  post_approval_required_at: string | null
}
