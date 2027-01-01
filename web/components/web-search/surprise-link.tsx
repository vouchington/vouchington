'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { getRandomLink } from '@/lib/api/client/random-link'
import { useOptionalAuth } from '@/lib/auth/context'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import type { WebSearchResultItem as Result } from '@/types/api-responses'
import { WebSearchResultItem } from './web-search-result-item'
import { useLinkVouches } from './use-link-vouches'
import { VouchLinkButton } from './vouch-link-button'

interface Props {
  scope: 'community' | 'following'
  query: string
  returnHref: string
}

export function SurpriseLink({ scope, query, returnHref }: Props) {
  const t = useTranslations()
  const signedIn = useOptionalAuth()?.isAuthenticated
  const [result, setResult] = useState<Result | null>(null)
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading')
  const [loadError, setLoadError] = useState('')
  const request = useRef(0)
  const vouch = useLinkVouches(result ? [result] : [])
  const shown = result && vouch(result)
  async function pick() {
    // The same link can come back, read before the vouch was stored.
    if (shown?.isSaving) return
    const id = ++request.current
    setStatus('loading')
    try {
      const response = await getRandomLink(scope, query, result?.url.id)
      if (request.current !== id) return
      setResult(response.result)
      setStatus('ready')
    } catch (err) {
      if (request.current !== id) return
      setLoadError(
        onError(err, { display: 'inline', fallback: t('shared.webSearch.surprise.error') }),
      )
      setStatus('error')
    }
  }
  return (
    <Dialog
      onOpenChange={open => {
        if (open) void pick()
        else request.current++
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant='outline'
          data-pw='web-search-surprise'
        >
          {t('shared.webSearch.surprise.action')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('shared.webSearch.surprise.action')}</DialogTitle>
          <DialogDescription>{t('shared.webSearch.surprise.description')}</DialogDescription>
        </DialogHeader>
        <div
          className='min-w-0'
          aria-live='polite'
        >
          {status === 'loading' ? (
            t('common.loading')
          ) : status === 'error' ? (
            <p role='alert'>{loadError}</p>
          ) : result && shown ? (
            <WebSearchResultItem
              result={result}
              returnHref={returnHref}
              vouch={shown}
            />
          ) : (
            <div className='space-y-3'>
              <p
                tabIndex={-1}
                ref={message => message?.focus()}
              >
                {t('shared.webSearch.surprise.empty')}
              </p>
              <VouchLinkButton loginReturnHref={signedIn ? undefined : returnHref} />
            </div>
          )}
        </div>
        {(status !== 'ready' || result) && (
          <div className='flex flex-wrap gap-2'>
            {status === 'ready' && result && (
              <Button asChild>
                <a
                  data-pw='web-search-open-link'
                  href={result.url.url}
                  target='_blank'
                  rel='nofollow noopener noreferrer'
                >
                  {t('shared.webSearch.surprise.open')}
                </a>
              </Button>
            )}
            <Button
              variant='outline'
              data-pw='web-search-another'
              aria-disabled={status === 'loading' || shown?.isSaving}
              onClick={() => {
                if (status !== 'loading') void pick()
              }}
            >
              {status === 'error'
                ? t('extracted.app.error.tryAgain_d8b8392e')
                : t('shared.webSearch.surprise.next')}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
