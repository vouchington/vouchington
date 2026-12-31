'use client'

import { changedFields } from '@/lib/changed-fields'
import { createCommunityPathname } from '@/lib/links/entity-href'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { updateCommunityPostTypeSettings } from '@/lib/api/client/communities'
import onError, { onSuccess } from '@/lib/on-error'
import type { Community } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'

interface CommunityPostTypeSettingsFormProps {
  community: Pick<
    Community,
    'id' | 'slug' | 'should_allow_review_posts' | 'should_allow_experience_posts'
  >
}

export function CommunityPostTypeSettingsForm({ community }: CommunityPostTypeSettingsFormProps) {
  const t = useTranslations()
  const router = useRouter()
  // oxlint-disable-next-line react-doctor/no-derived-useState -- form edits start from server values; refresh remounts after save.
  const [allowReviewPosts, setAllowReviewPosts] = useState(community.should_allow_review_posts)
  // oxlint-disable-next-line react-doctor/no-derived-useState -- form edits start from server values; refresh remounts after save.
  const [allowExperiencePosts, setAllowExperiencePosts] = useState(
    community.should_allow_experience_posts,
  )
  const saved = useRef({
    should_allow_review_posts: allowReviewPosts,
    should_allow_experience_posts: allowExperiencePosts,
  })
  const [isSaving, setIsSaving] = useState(false)
  const [isNavigating, startNavigation] = useTransition()
  const isBusy = isSaving || isNavigating

  async function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isBusy) return

    const form = event.currentTarget
    setIsSaving(true)
    try {
      const draft = {
        should_allow_review_posts: allowReviewPosts,
        should_allow_experience_posts: allowExperiencePosts,
      }
      const { community: updated } = await updateCommunityPostTypeSettings(
        community.id,
        changedFields(saved.current, draft),
      )
      saved.current = updated
      setAllowReviewPosts(current =>
        current === allowReviewPosts ? updated.should_allow_review_posts : current,
      )
      setAllowExperiencePosts(current =>
        current === allowExperiencePosts ? updated.should_allow_experience_posts : current,
      )
      onSuccess(
        t('extracted.communities.communityPostTypeSettingsForm.postTypeSettingsSaved_56838c16'),
      )
      // A late response must not take the moderator back after they leave.
      if (!form.isConnected) return
      startNavigation(() => {
        if (updated.slug === community.slug) return router.refresh()
        const path = createCommunityPathname(updated.slug, '/settings/moderation')
        router.replace(path + window.location.search + window.location.hash, { scroll: false })
      })
    } catch (err) {
      onError(err, {
        fallback: t(
          'extracted.communities.communityPostTypeSettingsForm.couldNotSavePostTypeSettings_76037ef5',
        ),
        tags: { form: 'community-post-type-settings' },
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className='space-y-3 rounded-md border bg-card text-card-foreground shadow-sm dark:shadow-none p-4'
    >
      <h3 className='text-lg font-semibold'>
        {t('extracted.communities.communityPostTypeSettingsForm.allowedPostTypes_05bea93e')}
      </h3>
      <fieldset
        disabled={isBusy}
        className='min-w-0 space-y-3'
      >
        <div className='flex items-center gap-2'>
          <Checkbox
            id='allow-review-posts'
            checked={allowReviewPosts}
            onCheckedChange={(checked: boolean | 'indeterminate') =>
              setAllowReviewPosts(checked === true)
            }
          />
          <Label
            htmlFor='allow-review-posts'
            className='cursor-pointer font-normal'
          >
            {t('extracted.communities.communityPostTypeSettingsForm.allowReviews_7743b469')}
          </Label>
        </div>
        <div className='flex items-center gap-2'>
          <Checkbox
            id='allow-experience-posts'
            checked={allowExperiencePosts}
            onCheckedChange={(checked: boolean | 'indeterminate') =>
              setAllowExperiencePosts(checked === true)
            }
          />
          <Label
            htmlFor='allow-experience-posts'
            className='cursor-pointer font-normal'
          >
            {t('extracted.communities.communityPostTypeSettingsForm.allowExperiences_0dde7ed3')}
          </Label>
        </div>
      </fieldset>
      <Button
        data-pw='community-post-type-settings-form-save-post-types'
        type='submit'
        size='sm'
        loading={isBusy}
        disabled={isBusy}
      >
        {isBusy
          ? t('extracted.communities.communityPostTypeSettingsForm.saving_dc85af8f')
          : t('extracted.communities.communityPostTypeSettingsForm.savePostTypes_b86dd4c9')}
      </Button>
    </form>
  )
}
