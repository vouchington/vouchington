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
  setPage,
  router,
}: {
  t: Translator
  page: LandingPageWithItems
  title: string
  subtitle: string
  slug: string
  setPage: Dispatch<SetStateAction<LandingPageWithItems>>
  router: { replace: (href: string) => void }
}) {
  try {
    const { landing_page } = await updateMyLandingPage(page.id, {
      title,
      subtitle: subtitle || null,
      slug,
    })
    const previousSlug = page.slug
    setPage(prev => ({ ...prev, ...landing_page }))
    onSuccess(t('extracted.actions.pageDetailsSaved_73756f3c'))
    if (landing_page.slug !== previousSlug) {
      router.replace(myLandingPageHref(landing_page))
    }
  } catch (err) {
    /* c8 ignore next -- error path requires injecting a save page details failure */
    onError(err, {
      fallback: t('extracted.actions.failedToSavePageDetails_7ee9ddf1'),
      displayMessageByCode: landingPageDisplayMessages(t),
    })
  }
}

export async function persistLandingPageItems({
  t,
  pageId,
  draftItems,
  setPage,
  setDraftItems,
  setItemLimit,
}: {
  t: Translator
  pageId: string
  draftItems: LandingPageItem[]
  setPage: (page: LandingPageWithItems) => void
  setDraftItems: (items: LandingPageItem[]) => void
  setItemLimit: (itemLimit: number) => void
}) {
  try {
    const { landing_page, item_limit } = await replaceMyLandingPageItems(pageId, {
      items: draftItems.map(toLandingPageItemInput),
    })
    setItemLimit(item_limit)
    setPage(landing_page)
    setDraftItems(landing_page.items)
    onSuccess(t('extracted.actions.landingPageContentSaved_6cc4e84c'))
  } catch (err) {
    /* c8 ignore next -- error path requires injecting a save landing page content failure */
    onError(err, { fallback: t('extracted.actions.failedToSaveLandingPageContent_924131a2') })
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
  router,
  setLoading,
}: {
  t: Translator
  pageId: string
  router: { push: (href: string) => void }
  setLoading: (loading: boolean) => void
}) {
  try {
    await deleteMyLandingPage(pageId)
    onSuccess(t('extracted.actions.landingPageDeleted_7c35be5b'))
    router.push('/my/landing-pages')
  } catch (err) {
    /* c8 ignore next 2 -- error path requires injecting a delete landing page failure */
    onError(err, { fallback: t('extracted.actions.failedToDeleteLandingPage_efc77121') })
    setLoading(false)
  }
}
