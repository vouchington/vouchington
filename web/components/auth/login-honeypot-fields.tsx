import type { RefObject } from 'react'
import { Input } from '@/components/ui/input'

interface LoginHoneypotFieldsProps {
  hpWebsiteRef: RefObject<HTMLInputElement | null>
  hpPhoneRef: RefObject<HTMLInputElement | null>
}

/** Fields only a bot fills in: off screen, out of the tab order and hidden from screen readers. */
export function LoginHoneypotFields({ hpWebsiteRef, hpPhoneRef }: LoginHoneypotFieldsProps) {
  return (
    <div
      aria-hidden='true'
      style={{
        position: 'absolute',
        left: '-9999px',
        opacity: 0,
        visibility: 'hidden',
      }}
    >
      <Input
        ref={hpWebsiteRef}
        name='hp_website'
        type='text'
        tabIndex={-1}
        autoComplete='off'
        defaultValue=''
      />
      <Input
        ref={hpPhoneRef}
        name='hp_phone'
        type='text'
        tabIndex={-1}
        autoComplete='off'
        defaultValue=''
      />
    </div>
  )
}
