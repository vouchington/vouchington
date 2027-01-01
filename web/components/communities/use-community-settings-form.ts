'use client'

import onError, { onSuccess } from '@/lib/on-error'
import { requestNavigation } from '@vouchington/react-unsaved-changes'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { archiveCommunity, unarchiveCommunity, updateCommunity } from '@/lib/api/client'
import { createCommunityPathname } from '@/lib/links/entity-href'
import type {
  Community,
  CommunityListType,
  CommunityMemberRosterVisibility,
} from '@/types/api-responses'

interface CommunitySettingsValues {
  name: string
  slug: string
  markdown: string | null
  visibility: 'public' | 'private'
  member_roster_visibility: CommunityMemberRosterVisibility
  list_type: CommunityListType | null
  post_approval_required_at: boolean
  member_invites_allowed_at: boolean
}

function getSettings(community: Community): CommunitySettingsValues {
  return {
    name: community.name,
    slug: community.slug,
    markdown: community.markdown || null,
    visibility: community.visibility,
    member_roster_visibility: community.member_roster_visibility,
    list_type: community.list_type ?? null,
    post_approval_required_at: !!community.post_approval_required_at,
    member_invites_allowed_at: !!community.member_invites_allowed_at,
  }
}

function getChangedSettings(
  values: CommunitySettingsValues,
  saved: CommunitySettingsValues,
): Partial<CommunitySettingsValues> {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([key, value]) => value !== saved[key as keyof CommunitySettingsValues],
    ),
  )
}

export function useCommunitySettingsForm(
  community: Community,
  onArchived?: () => void,
  onRestored?: () => void,
) {
  const t = useTranslations()
  const router = useRouter()
  const [pendingAction, setPendingAction] = useState<'save' | 'archive' | null>(null)
  const [isNavigating, startNavigation] = useTransition()
  // ast-grep-ignore: web-row-swap-needs-focus -- CommunityDangerZone keeps the same button for both presses
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState(community.name)
  const [slug, setSlug] = useState(community.slug)
  const [markdown, setMarkdown] = useState(community.markdown ?? '')
  const [visibility, setVisibility] = useState<'public' | 'private'>(community.visibility)
  const [memberRosterVisibility, setMemberRosterVisibility] =
    useState<CommunityMemberRosterVisibility>(community.member_roster_visibility)
  const [listType, setListType] = useState<'none' | CommunityListType>(
    community.list_type ?? 'none',
  )
  const [requiresPostApproval, setRequiresPostApproval] = useState(
    !!community.post_approval_required_at,
  )
  const [allowMemberInvites, setAllowMemberInvites] = useState(
    !!community.member_invites_allowed_at,
  )
  // Compare with what this form loaded or last saved, not with `community`: a page refresh can
  // bring in another tab's newer values, and the old ones still in the fields would look like edits.
  const [saved, setSaved] = useState(() => getSettings(community))
  const values: CommunitySettingsValues = {
    name: name.trim(),
    slug,
    markdown: markdown || null,
    visibility,
    member_roster_visibility: memberRosterVisibility,
    list_type: listType === 'none' ? null : listType,
    post_approval_required_at: requiresPostApproval,
    member_invites_allowed_at: allowMemberInvites,
  }
  const changed = getChangedSettings(values, saved)
  const isBusy = pendingAction !== null || isNavigating
  const [restoredArchive, setRestoredArchive] = useState<Community['archived_at']>(null)
  const isArchived = !!community.archived_at && community.archived_at !== restoredArchive
  const dirty = Object.keys(changed).length > 0

  // Another tab may have changed settings this save did not send, so show what is stored now.
  function showStored(stored: CommunitySettingsValues) {
    setSaved(stored)
    setName(stored.name)
    setSlug(stored.slug)
    setMarkdown(stored.markdown ?? '')
    setVisibility(stored.visibility)
    setMemberRosterVisibility(stored.member_roster_visibility)
    setListType(stored.list_type ?? 'none')
    setRequiresPostApproval(stored.post_approval_required_at)
    setAllowMemberInvites(stored.member_invites_allowed_at)
  }

  async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isBusy) return

    setError(null)
    setPendingAction('save')
    try {
      const response = await updateCommunity(community.id, changed)
      const stored = getSettings(response.community)
      showStored(stored)
      onSuccess(t('extracted.communities.communitySettingsForm.settingsSavedSuccessfully_2bbea710'))
      if (stored.slug !== community.slug) {
        startNavigation(() => router.push(createCommunityPathname(stored.slug, '/settings')))
      } else {
        startNavigation(() => router.refresh())
        setPendingAction(null)
      }
    } catch (err) {
      onError(err, { fallback: t('shared.requestError.communityUpdate') })
      setPendingAction(null)
    }
  }

  async function handleArchive() {
    if (!confirmArchive) {
      setConfirmArchive(true)
      return
    }
    if (isBusy) return

    setPendingAction('archive')
    try {
      const { community: stored } = isArchived
        ? await unarchiveCommunity(community.id)
        : await archiveCommunity(community.id)
      startNavigation(() => {
        if (isArchived) {
          onRestored?.()
          setPendingAction(null)
          setConfirmArchive(false)
          if (stored.slug === community.slug) return router.refresh()
          // Keep editing must leave the form usable without asking the owner to restore twice.
          setRestoredArchive(community.archived_at)
          requestNavigation(createCommunityPathname(stored.slug, '/settings'), router.push)
        } else {
          onArchived?.()
          router.push('/communities')
        }
      })
    } catch (err) {
      /* c8 ignore next 2 -- error path requires injecting an archive failure */
      setError(
        onError(err, { display: 'inline', fallback: t('shared.requestError.archiveUpdate') }),
      )
      setPendingAction(null)
    }
  }

  return {
    allowMemberInvites,
    confirmArchive,
    dirty,
    error,
    handleArchive,
    handleSubmit,
    isArchived,
    isBusy,
    listType,
    saving: pendingAction === 'save',
    archiving: pendingAction === 'archive',
    markdown,
    memberRosterVisibility,
    name,
    requiresPostApproval,
    setAllowMemberInvites,
    setListType,
    setMarkdown,
    setMemberRosterVisibility,
    setName,
    setRequiresPostApproval,
    setSlug,
    setVisibility,
    slug,
    visibility,
  }
}

export type CommunitySettingsFormState = ReturnType<typeof useCommunitySettingsForm>
