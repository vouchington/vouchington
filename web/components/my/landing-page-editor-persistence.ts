import { reportMissingEntry } from './report-missing-entry'
import { changedFields } from '@/lib/changed-fields'
import type { Translator } from '@ts-shared/ui-messages'
import type { Dispatch, SetStateAction } from 'react'
import {
  deleteMyLandingPage,
  replaceMyLandingPageItems,
  setDefaultMyLandingPage,
  updateMyLandingPage,
} from '@/lib/api/client'
import { myLandingPageHref } from '@/lib/links/entity-href'
import onError, { onSuccess } from '@/lib/on-error'
import { landingPageDisplayMessages } from '@/lib/api/landing-page-messages'
import { toLandingPageItemInput } from '@/components/my/landing-pages-manager/options'
import type { LandingPageItem, LandingPageWithItems } from '@/types/landing-pages'

export async function persistLandingPageDetails({
  t,
  page,
  title,
  subtitle,
  slug,
  onSaved,
}: {
  t: Translator
  page: Pick<LandingPageWithItems, 'id' | 'title' | 'subtitle' | 'slug'>
  title: string
  subtitle: string
  slug: string
  onSaved: (saved: Omit<LandingPageWithItems, 'items'>) => void
}) {
  try {
    const { landing_page } = await updateMyLandingPage(
      page.id,
      changedFields(page, {
        title,
        subtitle: subtitle || null,
        slug,
      }),
    )
    const previousSlug = page.slug
    onSaved(landing_page)
    onSuccess(t('extracted.actions.pageDetailsSaved_73756f3c'))
    if (landing_page.slug !== previousSlug) {
      // Keep the editor mounted so a slug change preserves unsaved items.
      window.history.replaceState(null, '', myLandingPageHref(landing_page))
    }
  } catch (err) {
    if (reportMissingEntry(err, t)) return
    onError(err, {
      fallback: t('extracted.actions.failedToSavePageDetails_7ee9ddf1'),
      displayMessageByCode: landingPageDisplayMessages(t),
    })
  }
}

export async function persistLandingPageItems({
  t,
  page,
  draftItems,
  setPage,
  setDraftItems,
  setItemLimit,
}: {
  t: Translator
  page: LandingPageWithItems
  draftItems: LandingPageItem[]
  setPage: (page: LandingPageWithItems) => void
  setDraftItems: (items: LandingPageItem[]) => void
  setItemLimit: (itemLimit: number) => void
}) {
  try {
    const { landing_page, item_limit } = await replaceMyLandingPageItems(page.id, {
      expected_item_ids: page.items.map(item => item.id),
      items: draftItems.map(toLandingPageItemInput),
    })
    setItemLimit(item_limit)
    setPage(landing_page)
    setDraftItems(landing_page.items)
    onSuccess(t('extracted.actions.landingPageContentSaved_6cc4e84c'))
  } catch (err) {
    if (reportMissingEntry(err, t)) return
    onError(err, {
      fallback: t('extracted.actions.failedToSaveLandingPageContent_924131a2'),
      displayMessageByCode: {
        LANDING_PAGE_ITEMS_CHANGED: t('settings.contentChanged'),
        LANDING_PAGE_SELECTION_UNAVAILABLE: t('settings.entryUnavailable'),
      },
    })
  }
}

export async function persistDefaultLandingPage({
  t,
  pageId,
  setPage,
}: {
  t: Translator
  pageId: string
  setPage: Dispatch<SetStateAction<LandingPageWithItems>>
}) {
  try {
    const { landing_page } = await setDefaultMyLandingPage(pageId)
    setPage(prev => ({ ...prev, is_default: landing_page.is_default }))
    onSuccess(t('extracted.actions.defaultLandingPageUpdated_1ebb1db6'))
  } catch (err) {
    /* c8 ignore next -- error path requires injecting a set default landing page failure */
    onError(err, { fallback: t('extracted.actions.failedToSetDefaultLandingPage_aa83d5da') })
  }
}

export async function deleteLandingPageEditorPage({
  t,
  pageId,
  onDeleted,
  setLoading,
}: {
  t: Translator
  pageId: string
  onDeleted: () => void
  setLoading: (loading: boolean) => void
}) {
  try {
    await deleteMyLandingPage(pageId)
    onSuccess(t('extracted.actions.landingPageDeleted_7c35be5b'))
    onDeleted()
  } catch (err) {
    /* c8 ignore next 2 -- error path requires injecting a delete landing page failure */
    onError(err, { fallback: t('extracted.actions.failedToDeleteLandingPage_efc77121') })
    setLoading(false)
  }
}
