'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import onError from '@/lib/on-error'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { createCommunity } from '@/lib/api/client'
import { ApiError } from '@vouchington/api-client'
import { communityHref } from '@/lib/links/entity-href'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { UsernameRequiredDialog } from '@/components/shared/username-required-dialog'
import { useAvailabilityCheck } from '@/hooks/use-availability-check'
import { countWords } from '@ts-shared/utils/text-metrics'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import {
  readContributionQuotaError,
  type ContributionQuotaError,
} from '@/lib/api/contribution-limit-message'
import { ContributionQuotaAlert } from '@/components/shared/contribution-limit-alert'
import { CreateCommunityDetailsFields } from './create-community-details-fields'

export function CreateCommunityForm() {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const { push } = useRouter()
  const [loading, setLoading] = useState(false)
  const [isCreated, setIsCreated] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [quotaError, setQuotaError] = useState<ContributionQuotaError | null>(null)
  const [usernameDialogOpen, setUsernameDialogOpen] = useState(false)

  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [markdown, setMarkdown] = useState('')
  const [visibility, setVisibility] = useState<'public' | 'private'>('public')
  const [allowMemberInvites, setAllowMemberInvites] = useState(true)
  const turnstile = useTurnstileToken('communities.create')

  const nameWordCount = countWords(name)
  const nameTooShort = name.length > 0 && nameWordCount < 3
  const slugAvailability = useAvailabilityCheck('community-slug')

  async function submitCreate() {
    try {
      const result = await createCommunity({
        name,
        slug: slug || undefined,
        markdown: markdown || undefined,
        visibility,
        member_invites_allowed_at: allowMemberInvites,
        cf_turnstile_response: turnstile.token ?? undefined,
      })
      setIsCreated(true)
      window.dispatchEvent(new CustomEvent('communities:created', { detail: result.community }))
      push(communityHref(result.community))
    } catch (err) {
      if (err instanceof ApiError && err.code === 'IDENTITY_REQUIRED') {
        // The username gate runs before captcha verification on the backend, so the
        // token is still unconsumed — keep it for the post-username retry.
        setUsernameDialogOpen(true)
        setLoading(false)
      } else {
        // The token was consumed by the backend's verification; get a fresh one.
        turnstile.reset()
        const quota = readContributionQuotaError(t, uiLocale, err, 'community')
        if (quota) {
          setQuotaError(quota)
        } else {
          setError(
            onError(err, {
              display: 'inline',
              fallback: t(
                'extracted.communities.createCommunityForm.failedToCreateCommunity_fc11ae3b',
              ),
            }),
          )
        }
        setLoading(false)
      }
    }
  }

  async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    // The dialog renders inside this form, so its submit bubbles here through the React tree.
    if (loading || usernameDialogOpen) return

    setError(null)
    setQuotaError(null)
    setLoading(true)
    await submitCreate()
  }

  return (
    <form
      onSubmit={handleSubmit}
      className='space-y-6'
    >
      {quotaError ? (
        <ContributionQuotaAlert quotaError={quotaError} />
      ) : (
        error && (
          <div
            role='alert'
            className='rounded-md bg-destructive/10 p-3 text-sm text-destructive'
          >
            {error}
          </div>
        )
      )}

      <fieldset
        disabled={loading}
        className='min-w-0 space-y-6'
      >
        <CreateCommunityDetailsFields
          allowMemberInvites={allowMemberInvites}
          markdown={markdown}
          name={name}
          nameTooShort={nameTooShort}
          setAllowMemberInvites={setAllowMemberInvites}
          setMarkdown={setMarkdown}
          setName={setName}
          setSlug={setSlug}
          setVisibility={setVisibility}
          slug={slug}
          slugAvailability={slugAvailability}
          visibility={visibility}
        />
      </fieldset>
      <p className='text-xs text-muted-foreground'>
        {t('extracted.communities.createCommunityForm.newCommunitiesCanHostMemberPosts_43645b9d')}
      </p>

      <UnsavedChangesGuard dirty={(name !== '' || slug !== '' || markdown !== '') && !isCreated} />
      <TurnstileField turnstile={turnstile} />

      <Button
        type='submit'
        loading={loading}
        disabled={loading || !name || nameWordCount < 3 || !turnstile.token}
        data-pw='create-community-submit-button'
      >
        {loading
          ? t('extracted.communities.createCommunityForm.creating_def70944')
          : t('extracted.communities.createCommunityForm.createCommunity_62cdc055')}
      </Button>

      <UsernameRequiredDialog
        open={usernameDialogOpen}
        title={t('extracted.communities.createCommunityForm.createAUsernameToCreateA_60becdca')}
        description={t(
          'extracted.communities.createCommunityForm.aUsernameIsRequiredToCreate_ffdd9ff1',
        )}
        submitLabel={t(
          'extracted.communities.createCommunityForm.createUsernameCommunity_137dbf29',
        )}
        onUsernameSet={() => {
          setUsernameDialogOpen(false)
          setLoading(true)
          void submitCreate()
        }}
        onClose={() => setUsernameDialogOpen(false)}
      />
    </form>
  )
}
