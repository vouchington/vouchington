'use client'

import { EditRetry } from '@/lib/edit-retry'
import { useRef, useState } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { LandingPageWithItems } from '@/types/landing-pages'
import { persistLandingPageDetails } from './landing-page-editor-persistence'

export function useLandingPageDetails(
  page: LandingPageWithItems,
  setPage: (page: LandingPageWithItems) => void,
  loading: boolean,
  setLoading: (value: boolean) => void,
) {
  const t = useTranslations()
  const retry = useRef(new EditRetry())
  const [baseline, setBaseline] = useState(() => ({
    title: page.title,
    subtitle: page.subtitle,
    slug: page.slug,
  }))
  const [title, setTitle] = useState(page.title)
  const [subtitle, setSubtitle] = useState(page.subtitle ?? '')
  const [slug, setSlug] = useState(page.slug)
  async function handleSaveDetails(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loading) return
    setLoading(true)
    await persistLandingPageDetails({
      retry: retry.current,
      t,
      page: { id: page.id, ...baseline },
      title,
      subtitle,
      slug,
      onSaved(saved) {
        setBaseline({ title: saved.title, subtitle: saved.subtitle, slug: saved.slug })
        setPage({ ...page, ...saved })
        setTitle(current => (current === title ? saved.title : current))
        setSubtitle(current => (current === subtitle ? (saved.subtitle ?? '') : current))
        setSlug(current => (current === slug ? saved.slug : current))
      },
    })
    setLoading(false)
  }

  return {
    title,
    subtitle,
    slug,
    setTitle,
    setSubtitle,
    setSlug,
    handleSaveDetails,
    changed:
      title !== baseline.title || subtitle !== (baseline.subtitle ?? '') || slug !== baseline.slug,
  }
}
