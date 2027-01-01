import { ButtonGroup } from '@/components/ui/button-group'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'

const PODCAST_PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const

export function PlaybackRateButtons({
  playbackRate,
  onChange,
}: {
  playbackRate: number
  onChange: (rate: number) => void
}) {
  const t = useTranslations()
  return (
    <ButtonGroup className='flex-wrap'>
      {PODCAST_PLAYBACK_RATES.map(rate => {
        const isActive = playbackRate === rate
        return (
          <Button
            key={rate}
            variant={isActive ? 'default' : 'outline'}
            size='touchSm'
            aria-pressed={isActive}
            aria-label={t('extracted.podcastPlayer.miniPlayer.setPlaybackSpeedToRateX_2fbc576b', {
              rate,
            })}
            onClick={() => onChange(rate)}
          >
            {t('extracted.podcastPlayer.miniPlayer.rateX_77f7014e', { rate })}
          </Button>
        )
      })}
    </ButtonGroup>
  )
}
